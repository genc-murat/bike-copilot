// =============================================================================
// Bike Copilot Lite - SuuntoPlus Sports App
// Smart cycling copilot for pacing, hydration, nutrition & fatigue management
// =============================================================================
//
// Architecture:
//   1. Endurance Status Engine  - fatigue estimation algorithm
//   2. Cardiac Drift Detection  - cardiovascular drift detection
//   3. Fuel Reminder Engine      - hydration & nutrition reminders
//   4. Climb Analysis Engine     - automatic climb detection & analysis
//   5. Ride Stress Score         - power-meter-free TSS alternative
//   6. Real-Time Recommendation Engine - decision tree & state machine
// =============================================================================

// -----------------------------------------------------------------------------
// Persistent State (module-level, persists across evaluate() calls)
// -----------------------------------------------------------------------------
var _state = null;
var _currentPage = 0;  // 0=t.html, 1=t2.html, 2=t3.html, 3=t4.html

function getState() {
  if (_state === null) {
    _state = {
      // -- Athlete profile (configurable) --
      age: 35,
      weightKg: 75,

      // -- Max HR estimation --
      maxHR: 185,            // 220 - 35 (default age)
      hrRest: 60,

      // -- HR zone thresholds (based on maxHR) --
      zone1: 0,  // < 60% maxHR  – Very Light
      zone2: 0,  // 60-70%       – Light
      zone3: 0,  // 70-80%       – Moderate
      zone4: 0,  // 80-90%       – Hard
      zone5: 0,  // 90-100%      – Maximum

      // -- HR History (rolling windows) --
      hrHistory: [],          // [{hr, speed, altitude, timestamp}]
      maxHistorySamples: 300, // ~5 min at 1/sec

      // -- Cumulative ride stats --
      totalAscent: 0,
      prevAltitude: null,
      rideStartTime: null,
      totalDurationSamples: 0,

      // -- Running averages --
      hrSum: 0,
      speedSum: 0,
      hrSamples: 0,
      speedSamples: 0,

      // -- Cardiac Drift State --
      driftBaselineHR: null,
      driftBaselineAvgSpeed: null,
      driftBaselineTime: null,
      driftBaselineSamples: [],
      driftConfidence: 0,

      // -- Aerobic Decoupling State --
      decoupleFirstHalfSamples: [],   // speed/HR ratio samples from first half
      decoupleSecondHalfSamples: [],  // speed/HR ratio samples from second half
      decoupleMidpoint: null,         // timestamp when ride reached midpoint

      // -- Pacing Efficiency State --
      pacingHRSamples: [],           // recent HR for variability calc
      PACING_WINDOW: 60,             // last 60 seconds for variability

      // -- Fuel Timers (seconds since last) --
      lastDrinkTime: 0,
      lastEatTime: 0,

      // -- Climb Detection --
      isClimbing: false,
      climbStartAltitude: null,
      climbStartTime: null,
      climbStartDistance: null,
      climbMaxGradient: 0,
      climbSegmentAscent: 0,
      climbPrevAltitude: null,
      climbHighPassSamples: [],     // gradient samples for smoothing
      sustainedClimbCount: 0,
      nonClimbingCount: 0,
      CLIMB_GRADIENT_THRESHOLD: 3, // %
      CLIMB_SETTLE_SECONDS: 20,

      // -- Zone accumulation --
      zoneTime: [0, 0, 0, 0, 0],  // seconds per zone 1-5

      // -- Reminder state (for auto-reset timing) --
      waterReminderStart: null,
      carbsReminderStart: null,
      fuelDeficitStart: null,

      // -- Recommendation state --
      lastRecMsg: "",
      recCooldown: 0,
      lastRecTime: 0,

      // -- HR Calibration (live HR-based) --
      peakHR: 0,             // highest HR observed during ride
      observedRestHR: null,  // HR observed while stationary (first ~30s)
      hrCalibrated: false,   // true if any calibration has been applied
      calibrationRecTimer: 0, // seconds remaining for calibration recommendation

      // -- Multi-page navigation --
      currentPage: 0,       // 0-3 (t.html, t2.html, t3.html, t4.html)
      pageTimer: 0,         // seconds on current page
      PAGE_INTERVAL: 8,     // switch pages every 8 seconds
      PAGE_COUNT: 4,        // total number of pages

      // -- HR Recovery Tracking --
      hrrPeakHR: 0,         // peak HR during last effort
      hrrRecoveryTimer: 0,  // seconds remaining for recovery recommendation
      hrrRecoveryRate: 0,   // last calculated recovery rate (bpm drop in 30s)
      hrrInRecovery: false, // currently in recovery window
      hrrStartTime: 0,      // when recovery window started

      // -- Cumulative Load Indicators --
      cumulativeStress: 0,  // cumulative stress index (0-100)
    };
  }
  return _state;
}

// -----------------------------------------------------------------------------
// Profiler: Compute all personalized thresholds from athlete profile
// Uses age, weightKg, maxHR, and hrRest to adjust every threshold
// to the individual athlete's physiology.
// -----------------------------------------------------------------------------
function computeProfileThresholds(s) {
  // ---- Base references ----
  var ageRef = 35;           // reference age
  var weightRef = 75;        // reference weight (kg)
  var hrRestRef = 60;        // reference resting HR

  // ---- Derived factors ----
  // ageFactor: 1.0 at age 35, higher = older
  var ageFactor = s.age > 0 ? clamp(s.age / ageRef, 0.6, 1.6) : 1.0;

  // weightFactor: 1.0 at 75kg
  var weightFactor = s.weightKg > 0 ? clamp(s.weightKg / weightRef, 0.5, 1.8) : 1.0;

  // fitnessFactor: lower resting HR = fitter = can handle more
  // 1.0 at hrRest=60, >1.0 for fitter athletes
  var fitnessFactor = s.hrRest > 0 ? clamp(hrRestRef / s.hrRest, 0.7, 1.5) : 1.0;

  // ---- 1. Cardiac Drift thresholds ----
  // Older/heavier athletes are more susceptible to drift -> tighter detection
  //  (lower thresholds = earlier warning)
  var driftSensitivity = clamp(1.0 / (ageFactor * weightFactor), 0.65, 1.4);
  s.DRIFT_LOW = Math.round(3 * driftSensitivity * 10) / 10;    // base 3%
  s.DRIFT_MED = Math.round(5 * driftSensitivity * 10) / 10;    // base 5%
  s.DRIFT_HIGH = Math.round(8 * driftSensitivity * 10) / 10;   // base 8%

  // ---- 2. Endurance Status thresholds ----
  // Fitter athletes can sustain higher effective intensity
  s.ENDURANCE_FRESH = Math.round(50 * fitnessFactor);
  s.ENDURANCE_STABLE = Math.round(65 * fitnessFactor);
  s.ENDURANCE_FATIGUE = Math.round(80 * fitnessFactor);

  // ---- 3. TRIMP (Ride Stress) thresholds ----
  // Heavier athletes experience more physiological stress at same exertion
  var trimpFactor = clamp(weightRef / s.weightKg, 0.5, 1.5);
  s.TRIMP_LOW = Math.round(50 * trimpFactor);
  s.TRIMP_MED = Math.round(100 * trimpFactor);
  s.TRIMP_HIGH = Math.round(200 * trimpFactor);

  // ---- 4. Pacing CV thresholds ----
  // Older athletes have naturally higher HRV, relax thresholds slightly
  var paceFactor = clamp(Math.sqrt(ageFactor), 0.85, 1.25);
  s.PACE_STEADY = Math.round(5 * paceFactor * 10) / 10;    // base 5%
  s.PACE_GOOD = Math.round(8 * paceFactor * 10) / 10;      // base 8%
  s.PACE_MODERATE = Math.round(12 * paceFactor * 10) / 10; // base 12%

  // ---- 5. Fuel intervals (weight-adjusted) ----
  // Heavier athletes dehydrate faster, need shorter intervals
  // Lighter athletes can go longer between hydration/nutrition
  var fuelFactor = clamp(weightRef / s.weightKg, 0.6, 1.6);
  s.FUEL_DRINK_HIGH = Math.round(12 * fuelFactor);   // base 12 min (high intensity)
  s.FUEL_DRINK_MOD = Math.round(15 * fuelFactor);    // base 15 min (moderate)
  s.FUEL_DRINK_LOW = Math.round(20 * fuelFactor);    // base 20 min (low)
  s.FUEL_EAT_HIGH = Math.round(40 * fuelFactor);     // base 40 min (high)
  s.FUEL_EAT_MOD = Math.round(50 * fuelFactor);      // base 50 min (moderate)
  s.FUEL_EAT_LOW = Math.round(60 * fuelFactor);      // base 60 min (low)
  s.FUEL_DEFICIT_TIME = Math.round(90 * fuelFactor); // base 90 min

  // ---- 6. Climb gradient threshold ----
  // Heavier riders detect climbs earlier (lower threshold = more sensitive)
  s.CLIMB_GRADIENT_THRESHOLD = Math.round((3 / Math.sqrt(weightFactor)) * 10) / 10;
  s.CLIMB_SETTLE_SECONDS = 20; // stays constant

  // ---- 7. Decoupling thresholds ----
  // Older/heavier: tighter decoupling detection
  var decoupleFactor = clamp(1.0 / (ageFactor * weightFactor) * 0.8, 0.7, 1.3);
  s.DECOUPLE_WARN = Math.round(5 * decoupleFactor * 10) / 10;     // base 5%
  s.DECOUPLE_CRITICAL = Math.round(8 * decoupleFactor * 10) / 10; // base 8%

  // ---- 8. Elevation penalty start ----
  // Heavier riders feel elevation earlier
  s.ELEVATION_START = Math.round(100 / weightFactor);

  // ---- 9. Speed ratio bounds for drift ----
  // Stay constant - these are signal quality checks, not physiology
  s.DRIFT_SPEED_LOW = 0.85;
  s.DRIFT_SPEED_HIGH = 1.15;
}

// -----------------------------------------------------------------------------
// HR Calibration: Updates hrRest and maxHR from live sensor data
// - hrRest: first HR reading at very low speed (stationary start)
// - maxHR: highest HR observed during the ride
// When calibration occurs, zones and thresholds are recomputed.
// -----------------------------------------------------------------------------
function calibrateHR(s, hr, speedKmh) {
  var calibrated = false;

  // ---- hrRest Calibration (first ~30s while stationary) ----
  // If rider is stopped/near-stopped and HR is low and valid
  if (s.totalDurationSamples < 30 && speedKmh < 1.5 &&
      hr > 30 && hr < 120 && hr > 0) {
    // Observed resting/standing HR — only update if lower than current
    if (s.observedRestHR === null || hr < s.observedRestHR) {
      s.observedRestHR = Math.round(hr);
    }
    // If observed is clearly a resting value (< 90) and lower than configured
    if (s.observedRestHR < s.hrRest && s.observedRestHR >= 30) {
      s.hrRest = s.observedRestHR;
      calibrated = true;
      // Mark as calibrated to avoid repeated recomputation
      if (s.observedRestHR >= 30) s.observedRestHR = -1;
    }
  }

  // ---- maxHR Calibration (peak HR tracking) ----
  if (hr > s.peakHR) {
    s.peakHR = hr;

    // If peak HR exceeds current maxHR, update maxHR
    if (hr > s.maxHR && hr >= 100 && hr <= 250) {
      s.maxHR = hr;
      calibrated = true;
    }

    // If peak HR is within 3% of maxHR and we've seen sustained high HR
    // (at least 60s of riding), infer higher maxHR
    if (hr > s.maxHR * 0.97 && hr < s.maxHR && s.totalDurationSamples > 60) {
      // Estimate maxHR = peakHR / 0.97 (peak is 97% of actual max)
      var estimatedMax = Math.round(hr / 0.97);
      if (estimatedMax > s.maxHR && estimatedMax <= 250) {
        s.maxHR = estimatedMax;
        calibrated = true;
      }
    }
  }

  // ---- Recompute zones and thresholds if calibrated ----
  if (calibrated) {
    s.hrCalibrated = true;
    s.calibrationRecTimer = 6;   // show HR CALIBRATED for 6 seconds
    updateZones(s);
    computeProfileThresholds(s);
  }
}

// -----------------------------------------------------------------------------
// Helper: Calculate HR zones from maxHR
// -----------------------------------------------------------------------------
function updateZones(s) {
  s.zone1 = Math.round(s.maxHR * 0.60);
  s.zone2 = Math.round(s.maxHR * 0.70);
  s.zone3 = Math.round(s.maxHR * 0.80);
  s.zone4 = Math.round(s.maxHR * 0.90);
  s.zone5 = s.maxHR;
}

// -----------------------------------------------------------------------------
// Helper: Determine HR zone (1-5) for a given HR
// -----------------------------------------------------------------------------
function getHRZone(hr, s) {
  if (hr < s.zone1) return 1;
  if (hr < s.zone2) return 2;
  if (hr < s.zone3) return 3;
  if (hr < s.zone4) return 4;
  return 5;
}

// -----------------------------------------------------------------------------
// Helper: clamp value
// -----------------------------------------------------------------------------
function clamp(val, min, max) {
  return val < min ? min : (val > max ? max : val);
}

// -----------------------------------------------------------------------------
// Helper: rolling average from a window
// -----------------------------------------------------------------------------
function rollingAvg(arr, key) {
  if (arr.length === 0) return 0;
  var sum = 0;
  for (var i = 0; i < arr.length; i++) {
    sum += key ? arr[i][key] : arr[i];
  }
  return sum / arr.length;
}

// -----------------------------------------------------------------------------
// Helper: get recent samples (last N seconds)
// -----------------------------------------------------------------------------
function getRecent(arr, seconds) {
  if (arr.length === 0) return [];
  var cutoff = arr[arr.length - 1].timestamp - seconds;
  var result = [];
  for (var i = arr.length - 1; i >= 0; i--) {
    if (arr[i].timestamp >= cutoff) {
      result.unshift(arr[i]);
    } else {
      break;
    }
  }
  return result;
}

// -----------------------------------------------------------------------------
// ENGINE 1: Endurance Status Engine
// Estimates current fatigue level based on HR, duration, elevation, and speed.
// -----------------------------------------------------------------------------
function computeEnduranceStatus(s) {
  // --- Calculate current intensity from % of maxHR ---
  var latestHR = s.hrHistory.length > 0 ? s.hrHistory[s.hrHistory.length - 1].hr : 0;
  if (latestHR === 0 || s.maxHR === 0) return 1; // STABLE

  var hrPct = (latestHR / s.maxHR) * 100;
  var durationMin = s.totalDurationSamples / 60;

  // --- Base endurance score ---
  var hrReserve = s.maxHR - s.hrRest;
  var hrRatio = hrReserve > 0 ? (latestHR - s.hrRest) / hrReserve : 0;
  var intensityFactor = clamp(hrRatio * 100, 0, 100);

  // --- Elevation penalty (personalized start threshold) ---
  var elevationPenalty = 0;
  var elevStart = s.ELEVATION_START || 100;
  if (s.totalAscent > elevStart) {
    elevationPenalty = Math.min(Math.floor(s.totalAscent / 500) * 5, 30);
  }

  // --- Duration penalty ---
  var durationPenalty = 0;
  if (durationMin > 60) {
    durationPenalty = Math.min(Math.floor((durationMin - 60) / 60) * 5, 25);
  }

  // --- Effective intensity ---
  var effectiveIntensity = intensityFactor + elevationPenalty + durationPenalty;

  // Early ride check (< 15 min) — HR only, personalized by fitness
  var enduranceFresh = s.ENDURANCE_FRESH || 50;
  var enduranceStable = s.ENDURANCE_STABLE || 65;
  var enduranceFatigue = s.ENDURANCE_FATIGUE || 80;
  var freshPct = Math.round(70 * (enduranceFresh / 50));
  var stablePct = Math.round(85 * (enduranceStable / 65));
  var fatiguingPct = Math.round(95 * (enduranceFatigue / 80));
  if (durationMin < 15) {
    if (hrPct < freshPct) return 0;      // FRESH
    if (hrPct < stablePct) return 1;      // STABLE
    if (hrPct < fatiguingPct) return 2;   // FATIGUING
    return 3;                               // CRITICAL
  }

  // Main logic (personalized thresholds)
  if (effectiveIntensity < s.ENDURANCE_FRESH) return 0;    // FRESH
  if (effectiveIntensity < s.ENDURANCE_STABLE) return 1;    // STABLE
  if (effectiveIntensity < s.ENDURANCE_FATIGUE) return 2;   // FATIGUING
  return 3;                                                    // CRITICAL
}


// -----------------------------------------------------------------------------
// ENGINE 2: Cardiac Drift Detection
// Detects cardiovascular drift: HR increase at steady pace over time.
// -----------------------------------------------------------------------------
function computeCardiacDrift(s) {
  if (s.hrHistory.length < 60) {
    return { level: 0, confidence: "LOW", baselineAge: 0 };
  }

  var recent = getRecent(s.hrHistory, 120);
  if (recent.length < 10) return { level: 0, confidence: "LOW", baselineAge: 0 };

  var avgRecentHR = rollingAvg(recent, "hr");
  var avgRecentSpeed = rollingAvg(recent, "speed");

  // --- Establish baseline after first 10-20 minutes ---
  if (s.totalDurationSamples > 600 && s.totalDurationSamples < 1200) {
    if (avgRecentSpeed > 2) {
      s.driftBaselineHR = avgRecentHR;
      s.driftBaselineAvgSpeed = avgRecentSpeed;
      s.driftBaselineTime = s.totalDurationSamples;
      return { level: 0, confidence: "MEDIUM", baselineAge: 0 };
    }
  }

  if (s.driftBaselineHR === null || s.driftBaselineAvgSpeed === null) {
    return { level: 0, confidence: "LOW", baselineAge: 0 };
  }

  var baselineAge = (s.totalDurationSamples - s.driftBaselineTime) / 60;
  if (baselineAge < 15) {
    return { level: 0, confidence: "MEDIUM", baselineAge: baselineAge };
  }

  var speedLow = s.DRIFT_SPEED_LOW || 0.85;
  var speedHigh = s.DRIFT_SPEED_HIGH || 1.15;
  var speedRatio = s.driftBaselineAvgSpeed > 0 ? avgRecentSpeed / s.driftBaselineAvgSpeed : 1;
  if (speedRatio < speedLow || speedRatio > speedHigh) {
    return { level: 0, confidence: "LOW", baselineAge: baselineAge };
  }

  var hrDiff = avgRecentHR - s.driftBaselineHR;
  var hrDriftPct = s.driftBaselineHR > 0 ? (hrDiff / s.driftBaselineHR) * 100 : 0;
  var ageConfidence = clamp(Math.floor(baselineAge / 15), 1, 3);

  // Personalized drift thresholds (age/weight-adjusted)
  var driftLow = s.DRIFT_LOW || 3;
  var driftMed = s.DRIFT_MED || 5;
  var driftHigh = s.DRIFT_HIGH || 8;
  var level, confidence;
  if (hrDriftPct < driftLow) {
    level = 0; confidence = "HIGH";
  } else if (hrDriftPct < driftMed) {
    level = 1; confidence = ageConfidence >= 2 ? "HIGH" : "MEDIUM";
  } else if (hrDriftPct < driftHigh) {
    level = 2; confidence = "HIGH";
  } else {
    level = 3; confidence = "HIGH";
  }

  if (s.isClimbing) {
    confidence = "LOW";
  }

  s.driftConfidence = confidence === "HIGH" ? 1 : (confidence === "MEDIUM" ? 0.5 : 0.1);
  return { level: level, confidence: confidence, baselineAge: baselineAge };
}

// -----------------------------------------------------------------------------
// ENGINE 3: Fuel Reminder Engine
// Hydration and nutrition timing based on duration and intensity.
// -----------------------------------------------------------------------------
function computeFuelStatus(s) {
  var durationSec = s.totalDurationSamples;
  var durationMin = durationSec / 60;

  // ---- Hydration Schedule ----
  // Drink every 15-20 minutes, more often if high intensity
  var hr = s.hrHistory.length > 0 ? s.hrHistory[s.hrHistory.length - 1].hr : 0;
  var hrPct = s.maxHR > 0 ? (hr / s.maxHR) * 100 : 0;

  // Intensity-based hydration interval (personalized by weight)
  var drinkInterval = hrPct > 80 ? (s.FUEL_DRINK_HIGH || 12) : (hrPct > 65 ? (s.FUEL_DRINK_MOD || 15) : (s.FUEL_DRINK_LOW || 20));

  var elapsedSinceDrink = (durationSec - s.lastDrinkTime) / 60;
  var waterTimer = Math.max(0, Math.round(drinkInterval - elapsedSinceDrink));
  var waterDue = elapsedSinceDrink >= drinkInterval;

  // ---- Nutrition Schedule (personalized by weight) ----
  var eatInterval = hrPct > 80 ? (s.FUEL_EAT_HIGH || 40) : (hrPct > 65 ? (s.FUEL_EAT_MOD || 50) : (s.FUEL_EAT_LOW || 60));

  var elapsedSinceEat = (durationSec - s.lastEatTime) / 60;
  var carbsTimer = Math.max(0, Math.round(eatInterval - elapsedSinceEat));
  var carbsDue = elapsedSinceEat >= eatInterval;

  // ---- Fuel Deficit Warning (personalized threshold) ----
  var fuelDeficit = false;
  var deficitTime = s.FUEL_DEFICIT_TIME || 90;
  if (durationMin >= deficitTime && elapsedSinceEat >= deficitTime) {
    fuelDeficit = true;
  }

  // ---- Determine fuel status category ----
  var fuelStatus = "OK";
  if (fuelDeficit) {
    fuelStatus = "FUEL_DEFICIT";
  } else if (waterDue && carbsDue) {
    fuelStatus = "DRINK_EAT";
  } else if (waterDue) {
    fuelStatus = "DRINK";
  } else if (carbsDue) {
    fuelStatus = "EAT";
  }

  return {
    status: fuelStatus,
    waterTimer: waterTimer,
    carbsTimer: carbsTimer,
    waterDue: waterDue,
    carbsDue: carbsDue,
    fuelDeficit: fuelDeficit
  };
}

// -----------------------------------------------------------------------------
// ENGINE 4: Climb Analysis Engine
// Automatic climb detection, VAM calculation, and gradient analysis.
// -----------------------------------------------------------------------------
function computeClimbAnalysis(s, currentAltitude, currentSpeed, currentDistance) {
  // Validate inputs
  var hasAltitude = currentAltitude !== null && currentAltitude !== undefined && !isNaN(currentAltitude) && currentAltitude > -500;
  var hasSpeed = currentSpeed !== null && currentSpeed !== undefined && !isNaN(currentSpeed) && currentSpeed >= 0;
  var hasDistance = currentDistance !== null && currentDistance !== undefined && !isNaN(currentDistance) && currentDistance >= 0;

  // --- Smooth gradient with a moving window ---
  if (hasAltitude) {
    // Valid altitude
    if (s.climbPrevAltitude !== null) {
      var altDiff = currentAltitude - s.climbPrevAltitude;

      // Accumulate ascent
      if (altDiff > 0) {
        s.totalAscent += altDiff;
      }

      // Store gradient sample (altitude change per second ~= vertical speed m/s)
      s.climbHighPassSamples.push(altDiff);

      // Keep last 10 samples for smoothing
      if (s.climbHighPassSamples.length > 10) {
        s.climbHighPassSamples.shift();
      }
    }
    s.climbPrevAltitude = currentAltitude;
  }

  // --- Calculate smoothed gradient ---
  var smoothedVerticalSpeed = 0;
  if (s.climbHighPassSamples.length >= 5) {
    var sum = 0;
    for (var i = 0; i < s.climbHighPassSamples.length; i++) {
      sum += s.climbHighPassSamples[i];
    }
    // Average vertical speed in m/s
    smoothedVerticalSpeed = sum / s.climbHighPassSamples.length;
  }

  // Gradient = vertical speed / horizontal speed * 100
  // Note: currentSpeed must be in m/s for correct gradient calculation
  var currentGradient = 0;
  if (hasSpeed && currentSpeed > 1.0) { // > 3.6 km/h (1 m/s = 3.6 km/h)
    currentGradient = (smoothedVerticalSpeed / currentSpeed) * 100;
    currentGradient = clamp(currentGradient, -20, 30);
  }

  // --- Climb state machine ---
  if (currentGradient >= s.CLIMB_GRADIENT_THRESHOLD + 1) {
    s.sustainedClimbCount++;
    s.nonClimbingCount = 0;
  } else {
    s.nonClimbingCount++;
    if (s.nonClimbingCount > s.CLIMB_SETTLE_SECONDS) {
      s.sustainedClimbCount = Math.max(0, s.sustainedClimbCount - 1);
    }
  }

  var minSamplesForClimb = 15; // ~15 seconds sustained

  if (s.sustainedClimbCount >= minSamplesForClimb && !s.isClimbing) {
    // Climb started
    s.isClimbing = true;
    s.climbStartAltitude = hasAltitude ? currentAltitude : s.climbPrevAltitude;
    s.climbStartTime = s.totalDurationSamples;
    s.climbStartDistance = hasDistance ? currentDistance : (s.climbStartDistance || 0);
    s.climbSegmentAscent = 0;
    s.climbMaxGradient = currentGradient;
  } else if (s.sustainedClimbCount < 3 && s.isClimbing) {
    // Climb ended
    s.isClimbing = false;
    s.climbStartAltitude = null;
    s.climbStartTime = null;
    s.climbStartDistance = null;
    s.climbSegmentAscent = 0;
    s.climbMaxGradient = 0;
  }

  // Track ascent during climb
  if (s.isClimbing && s.climbPrevAltitude !== null && hasAltitude && s.climbStartAltitude !== null) {
    // Recalculate segment ascent
    s.climbSegmentAscent = currentAltitude - s.climbStartAltitude;
    if (s.climbSegmentAscent < 0) s.climbSegmentAscent = 0;

    if (currentGradient > s.climbMaxGradient) {
      s.climbMaxGradient = currentGradient;
    }
  }

  // --- VAM Calculation (Vertical Ascent Meters per hour) ---
  var vam = 0;
  if (s.isClimbing && s.climbStartTime !== null) {
    var climbDurationHours = (s.totalDurationSamples - s.climbStartTime) / 3600;
    if (climbDurationHours > 0) {
      vam = Math.round(s.climbSegmentAscent / climbDurationHours);
    }
  }

  // --- Average gradient of current climb ---
  var avgGradient = 0;
  if (s.isClimbing && s.climbStartDistance !== null && hasDistance) {
    var distGain = currentDistance - s.climbStartDistance;
    if (distGain > 10) { // at least 10m distance
      avgGradient = (s.climbSegmentAscent / distGain) * 100;
      avgGradient = clamp(avgGradient, 0, 30);
    }
  }

  return {
    detected: s.isClimbing,
    currentGradient: Math.round(currentGradient * 10) / 10,
    avgGradient: Math.round(avgGradient * 10) / 10,
    segmentAscent: Math.round(s.climbSegmentAscent),
    vam: vam,
    totalAscent: Math.round(s.totalAscent)
  };
}

// -----------------------------------------------------------------------------
// ENGINE 5: Ride Stress Score (Banister TRIMP-based)
// Scientific: Banister TRIMP = duration(min) x HRratio x 0.64e^(1.92 x HRratio)
// where HRratio = (HR - HRrest) / (HRmax - HRrest)
// -----------------------------------------------------------------------------
function computeRideStress(s) {
  var durationMin = s.totalDurationSamples / 60;
  if (durationMin < 5 || s.hrSamples < 10) return { score: "LOW", value: 0 };

  // --- Banister TRIMP calculation ---
  // Use average HR from the ride for a more stable score
  var avgHR = s.hrSamples > 0 ? Math.round(s.hrSum / s.hrSamples) : 0;
  var hrReserve = s.maxHR - s.hrRest;
  var hrRatio = hrReserve > 0 ? clamp((avgHR - s.hrRest) / hrReserve, 0, 1) : 0;

  // TRIMP = duration x HRratio x 0.64e^(1.92 x HRratio)
  // The exponential factor accounts for disproportionate strain at high intensity
  var trimpRaw = durationMin * hrRatio * 0.64 * Math.exp(1.92 * hrRatio);

  // --- Elevation bonus (research: +5% per 200m ascent) ---
  var ascentFactor = s.totalAscent > 0 ? 1 + Math.min(Math.floor(s.totalAscent / 200) * 0.05, 0.4) : 1;

  // --- Apply elevation and normalize ---
  var rawScore = Math.round(trimpRaw * ascentFactor);
  rawScore = isNaN(rawScore) ? 0 : rawScore;

  // --- Categorize (personalized TRIMP thresholds by weight) ---
  var trimpLow = s.TRIMP_LOW || 50;
  var trimpMed = s.TRIMP_MED || 100;
  var trimpHigh = s.TRIMP_HIGH || 200;
  var score;
  if (rawScore < trimpLow) {
    score = "LOW";
  } else if (rawScore < trimpMed) {
    score = "MEDIUM";
  } else if (rawScore < trimpHigh) {
    score = "HIGH";
  } else {
    score = "EXTREME";
  }

  return { score: score, value: rawScore };
}

// -----------------------------------------------------------------------------
// ENGINE 9: HR Recovery Tracking
// Detects high-effort → recovery transitions and calculates HR recovery rate.
// Scientific: >22 bpm drop in 30s = good recovery, <10 bpm = poor recovery.
// -----------------------------------------------------------------------------
function computeHRRecovery(s, hr, speedKmh, now) {
  // ---- Track peak HR during effort ----
  // Rider is in effort: speed > 10 km/h and HR > 70% maxHR
  if (speedKmh > 10 && hr > 0 && hr < 250 && s.maxHR > 0 && hr > s.maxHR * 0.70) {
    if (hr > s.hrrPeakHR) {
      s.hrrPeakHR = hr;
    }
    // If we were tracking recovery but rider sped up again, reset
    if (s.hrrInRecovery) {
      s.hrrInRecovery = false;
      s.hrrStartTime = 0;
    }
    return;
  }

  // ---- Detect recovery: speed dropped significantly after effort ----
  // Conditions: had peak HR, speed < 8 km/h, not climbing, valid HR
  if (s.hrrPeakHR > 0 && speedKmh < 8 && !s.isClimbing && hr > 20 && hr < 250) {
    if (!s.hrrInRecovery) {
      // Start recovery window
      s.hrrInRecovery = true;
      s.hrrStartTime = now;
      s.hrrRecoveryRate = 0; // Reset for fresh calculation
    }

    // After 30 seconds in recovery, calculate rate
    if (s.hrrRecoveryRate === 0 && now - s.hrrStartTime >= 30) {
      s.hrrRecoveryRate = s.hrrPeakHR - hr;
      if (s.hrrRecoveryRate > 20) {
        s.hrrRecoveryTimer = 6; // Show code 30 for 6 seconds
      } else if (s.hrrRecoveryRate > 0 && s.hrrRecoveryRate < 10) {
        // Show code 31 for 6 seconds (but only if not already showing 30)
        if (s.hrrRecoveryTimer === 0) {
          s.hrrRecoveryTimer = 6;
        }
      }
    }
  } else if (s.hrrInRecovery && speedKmh >= 8) {
    // Rider accelerated before recovery completed — reset
    s.hrrInRecovery = false;
    s.hrrStartTime = 0;
    s.hrrRecoveryRate = 0;
  }

  // Reset peak HR after recovery window fully expires
  if (s.hrrRecoveryRate > 0 && s.hrrRecoveryTimer === 0 && now - s.hrrStartTime > 60) {
    s.hrrPeakHR = 0;
    s.hrrRecoveryRate = 0;
    s.hrrInRecovery = false;
  }
}

// -----------------------------------------------------------------------------
// ENGINE 10: Cumulative Load & Thermal Stress Estimator
// Combines cardiac drift, duration, HR recovery, and TRIMP to estimate
// cumulative physiological load. High load = risk of heat stress / fatigue.
// -----------------------------------------------------------------------------
function computeCumulativeLoad(s, driftLevel, stressVal, durationMin, hr, now) {
  // Early ride: not enough data
  if (durationMin < 20) return 0;

  // --- Factor 1: Duration penalty ---
  var durationScore = 0;
  if (durationMin > 120) durationScore = 30;
  else if (durationMin > 90) durationScore = 20;
  else if (durationMin > 60) durationScore = 10;

  // --- Factor 2: Drift penalty ---
  var driftScore = driftLevel * 15; // level 1=15, 2=30, 3=45

  // --- Factor 3: TRIMP intensity ---
  var trimpScore = 0;
  if (stressVal > 200) trimpScore = 30;
  else if (stressVal > 100) trimpScore = 15;
  else if (stressVal > 50) trimpScore = 5;

  // --- Factor 4: Poor HR recovery (if available) ---
  var recoveryPenalty = 0;
  if (s.hrrRecoveryRate > 0 && s.hrrRecoveryRate < 10) {
    recoveryPenalty = 20;
  }

  // --- Factor 5: High sustained HR (> 85% maxHR) ---
  var hrIntensityScore = 0;
  if (hr > 0 && s.maxHR > 0 && hr > s.maxHR * 0.85) {
    hrIntensityScore = 15;
  }

  // --- Combined score ---
  var total = durationScore + driftScore + trimpScore + recoveryPenalty + hrIntensityScore;
  total = clamp(total, 0, 100);
  s.cumulativeStress = total;

  return total;
}

// -----------------------------------------------------------------------------
// ENGINE 6: Real-Time Recommendation Engine
// Returns a numeric message code (0-35) based on current ride state.
// -----------------------------------------------------------------------------
function computeRecommendation(s, enduranceCode, driftCode, fuel, climb, stress, decouplePct, pacingIndex, durationMin, currentEF, cadEff, vam, hrrCode, cumulativeLoad) {
  var now = s.totalDurationSamples;

  // Priority-based decision tree (returns numeric code)
  // --- PRIORITY 1: Critical ---
  if (enduranceCode === 3) return 4;  // SLOW DOWN!
  if (driftCode === 3) return 5;      // CARDIAC DRIFT CRITICAL!
  if (fuel.fuelDeficit) return 6;     // FUEL DEFICIT!

  // --- PRIORITY 1b: Aerobic Decoupling warning (personalized thresholds) ---
  // decouplePct is negative when efficiency drops (speed/HR ratio decreases)
  var decoupleCrit = -(s.DECOUPLE_CRITICAL || 8);
  var decoupleWarn = -(s.DECOUPLE_WARN || 5);
  if (decouplePct < decoupleCrit) return 20;  // PACE EFFICIENCY DROPPING!
  if (decouplePct < decoupleWarn) return 21;  // EFFICIENCY DECREASING - HYDRATE?

  // --- PRIORITY 2: Urgent needs ---
  if (fuel.waterDue && fuel.carbsDue) return 3;  // DRINK & EAT
  if (fuel.waterDue) return 1;                    // DRINK WATER
  if (fuel.carbsDue) return 2;                    // EAT CARBS

  // --- PRIORITY 3: Pacing ---
  if (enduranceCode === 2) {  // FATIGUING
    return climb.detected ? 8 : 7;
  }
  if (driftCode === 2) return 9;   // HIGH drift
  if (driftCode === 1) return 10;  // MODERATE drift

  // --- PRIORITY 3b: Erratic pacing ---
  if (pacingIndex === 3) return 22;  // ERRATIC PACE - STEADY UP
  if (pacingIndex === 2 && durationMin > 30) return 23;  // PACE UNSTEADY

  // --- PRIORITY 3c: Efficiency & Cadence (new metrics) ---
  // Efficiency Factor < 0.4 = very inefficient (hr too high for speed)
  if (currentEF !== undefined && parseFloat(currentEF) > 0 && parseFloat(currentEF) < 0.4) return 25;  // EFFICIENCY LOW
  // Cadence Efficiency > 2.5 = HR too high for cadence (inefficient spinning)
  if (cadEff !== undefined && parseFloat(cadEff) > 2.5) return 26;  // CADENCE HIGH
  // VAM < 300 on a detected climb = struggling
  if (climb.detected && vam > 0 && vam < 300) return 27;  // VAM LOW
  // Good efficiency = EF > 1.0 (encouragement)
  if (currentEF !== undefined && parseFloat(currentEF) > 1.0) return 28;  // EFFICIENCY GOOD
  // Good cadence efficiency = HR/cadence < 1.5
  if (cadEff !== undefined && parseFloat(cadEff) > 0 && parseFloat(cadEff) < 1.5) return 29;  // CADENCE GOOD

  // --- PRIORITY 3d: Recovery & Cumulative Load ---
  // HR Recovery Poor (recovery < 10 bpm) — autonomic fatigue
  if (hrrCode === 31) return 31;  // HR RECOVERY POOR
  // Thermal load / heat stress (high drift + long duration + cumulative stress)
  if (cumulativeLoad > 80) return 32;  // THERMAL LOAD HIGH
  // HR Recovery Good (recovery > 20 bpm) — encouragement
  if (hrrCode === 30) return 30;  // HR RECOVERY GOOD

  // --- PRIORITY 4: Technical ---
  if (climb.detected) {
    if (climb.currentGradient > 8) return 11;
    if (climb.currentGradient > 5) return 12;
    return 13;
  }

  // --- PRIORITY 4b: Additional warnings ---
  // Recovery needed: very high cumulative stress nearing ride end
  if (cumulativeLoad > 70 && durationMin > 120) return 35;  // RECOVERY NEEDED
  // Sweat loss risk: long ride + high drift + moderate+ TRIMP
  if (durationMin > 60 && cumulativeLoad > 50 && cumulativeLoad <= 70) return 33;  // SWEAT LOSS RISING
  // Performance trend: long ride + significant cumulative load
  if (durationMin > 90 && cumulativeLoad > 40) return 34;  // PERFORMANCE DROP

  // --- PRIORITY 5: Encouragement ---
  if (enduranceCode === 0) {  // FRESH
    return durationMin < 5 ? 14 : 15;
  }
  if (enduranceCode === 1) {  // STABLE
    return durationMin > 120 ? 16 : 17;
  }

  // --- Fallback ---
  return 0;
}

// -----------------------------------------------------------------------------
// onLoad(): Called when the app is loaded / initialized
// -----------------------------------------------------------------------------
function onLoad(input, output) {
  // Reset page to 1 for fresh ride
  _currentPage = 0;

  // Create fresh state directly (no need to call getState first)
  _state = {
    // -- Athlete profile (auto-read from watch, fallbacks to defaults) --
    age: 35,
    weightKg: 75,
    maxHR: 185,
    hrRest: 60,
    zone1: 0,
    zone2: 0,
    zone3: 0,
    zone4: 0,
    zone5: 0,
    hrHistory: [],
    maxHistorySamples: 300,
    totalAscent: 0,
    prevAltitude: null,
    rideStartTime: null,
    totalDurationSamples: 0,
    hrSum: 0,
    speedSum: 0,
    hrSamples: 0,
    speedSamples: 0,
    driftBaselineHR: null,
    driftBaselineAvgSpeed: null,
    driftBaselineTime: null,
    driftBaselineSamples: [],
    driftConfidence: 0,
    lastDrinkTime: 0,
    lastEatTime: 0,
    isClimbing: false,
    climbStartAltitude: null,
    climbStartTime: null,
    climbStartDistance: null,
    climbMaxGradient: 0,
    climbSegmentAscent: 0,
    climbPrevAltitude: null,
    climbHighPassSamples: [],
    sustainedClimbCount: 0,
    nonClimbingCount: 0,
    CLIMB_GRADIENT_THRESHOLD: 3,
    CLIMB_SETTLE_SECONDS: 20,
    zoneTime: [0, 0, 0, 0, 0],
    waterReminderStart: null,
    carbsReminderStart: null,
    fuelDeficitStart: null,
    lastRecMsg: "",
    recCooldown: 0,
    lastRecTime: 0,
    currentPage: 0,
    pageTimer: 0,
    PAGE_INTERVAL: 8,
    PAGE_COUNT: 4,
    hrrPeakHR: 0,
    hrrRecoveryTimer: 0,
    hrrRecoveryRate: 0,
    hrrInRecovery: false,
    hrrStartTime: 0,
    cumulativeStress: 0,
    decoupleFirstHalfSamples: [],
    decoupleSecondHalfSamples: [],
    decoupleMidpoint: null,
    pacingHRSamples: [],
    PACING_WINDOW: 60,
    peakHR: 0,
    observedRestHR: null,
    hrCalibrated: false,
    calibrationRecTimer: 0,
  };
  var s = _state;

  // ---- Auto-read athlete profile from Suunto watch inputs ----
  // Falls back to hardcoded defaults if watch doesn't provide these values
  if (input.Age !== undefined && input.Age !== null && !isNaN(input.Age) && input.Age >= 10 && input.Age <= 120) {
    s.age = Math.round(input.Age);
  }
  if (input.Weight !== undefined && input.Weight !== null && !isNaN(input.Weight) && input.Weight >= 20 && input.Weight <= 250) {
    s.weightKg = Math.round(input.Weight);
  }
  if (input.RestingHR !== undefined && input.RestingHR !== null && !isNaN(input.RestingHR) && input.RestingHR >= 30 && input.RestingHR <= 100) {
    s.hrRest = Math.round(input.RestingHR);
  }

  // ---- MaxHR: use watch input if available, otherwise estimate from age ----
  if (input.MaxHR !== undefined && input.MaxHR !== null && !isNaN(input.MaxHR) && input.MaxHR >= 100 && input.MaxHR <= 250) {
    s.maxHR = Math.round(input.MaxHR);
  } else {
    s.maxHR = 220 - s.age;
  }
  updateZones(s);

  // Compute all personalized thresholds from athlete profile
  computeProfileThresholds(s);

  // Reset all outputs (strings avoid .000 decimal issue on SuuntoPlus)
  output.enduranceStatus = "STABLE";
  output.currentHR = "--";
  output.cardiacDrift = "0";
  output.fuelWaterTimer = "20";
  output.fuelCarbsTimer = "60";
  output.climbDetected = "0";
  output.climbGradient = "0";
  output.totalAscent = "0";
  output.rideStress = "0";
  output.recommendation = "19";
  output.pacingIndex = "2";
  output.calibratedMaxHR = "185";
  output.calibratedRestHR = "60";
  output.decouplePct = "0";
  output.efficiencyFactor = "0";
  output.vam = "0";
  output.cadenceEfficiency = "0";
  output.hrRecoveryRate = "0";
  output.cumulativeStress = "0";
}

// -----------------------------------------------------------------------------
// evaluate(): Called approximately once per second during the exercise
// Main processing pipeline
// -----------------------------------------------------------------------------
function evaluate(input, output) {
  var s = getState();

  // ---- 1. Read sensor inputs ----
  var duration = input.Duration;
  var hr = input.HeartRate;
  var speed = input.Speed;
  var altitude = input.Altitude;
  var cadence = input.Cadence;
  var distance = input.Distance;

  // ---- 2. Validate and normalize inputs ----
  if (duration !== undefined && duration !== null && !isNaN(duration)) {
    s.totalDurationSamples = duration;
  } else if (duration === undefined || duration === null) {
    // Use internal counter as fallback
    s.totalDurationSamples = (s.totalDurationSamples || 0) + 1;
  } else {
    s.totalDurationSamples = (s.totalDurationSamples || 0) + 1;
  }

  var now = s.totalDurationSamples;
  var durationMin = now / 60;

  // Normalize speed: Suunto provides in m/s, convert to km/h for display
  var speedKmh = 0;
  if (speed !== undefined && speed !== null && !isNaN(speed) && speed >= 0) {
    speedKmh = speed * 3.6;
  }

  // ---- 3. Record HR history (for drift detection & averages) ----
  if (hr !== undefined && hr !== null && !isNaN(hr) && hr > 20 && hr < 250) {
    s.hrHistory.push({
      hr: hr,
      speed: speedKmh,
      altitude: altitude,
      timestamp: now
    });

    // Trim history
    if (s.hrHistory.length > s.maxHistorySamples) {
      s.hrHistory.shift();
    }

    // Running averages
    s.hrSum += hr;
    s.hrSamples++;
    output.currentHR = Math.round(hr).toString();

    // Zone tracking
    var zone = getHRZone(hr, s);
    if (zone >= 1 && zone <= 5) {
      s.zoneTime[zone - 1]++;
    }

    // ---- HR Calibration (update hrRest/maxHR from live data) ----
    calibrateHR(s, hr, speedKmh);
  }

  // Running speed average
  if (speed !== undefined && speed !== null && !isNaN(speed)) {
    s.speedSum += speedKmh;
    s.speedSamples++;
  }

  // ---- 4. ENGINE 1: Endurance Status ----
  var enduranceCode = computeEnduranceStatus(s);
  output.enduranceStatus = enduranceCode.toString();

  // ---- 5. ENGINE 2: Cardiac Drift ----
  var drift = computeCardiacDrift(s);
  output.cardiacDrift = drift.level.toString();

  // ---- 6. ENGINE 3: Fuel Reminder ----
  var fuel = computeFuelStatus(s);
  output.fuelWaterTimer = fuel.waterDue ? "NOW" : fuel.waterTimer.toString();
  output.fuelCarbsTimer = fuel.carbsDue ? "NOW" : fuel.carbsTimer.toString();

  // ---- Fuel auto-consume with minimum display time ----
  var displaySeconds = 6; // Show reminder for 6 seconds before auto-reset

  // Water reminder: show for displaySeconds, then auto-consume
  if (fuel.waterDue) {
    if (s.waterReminderStart === null) s.waterReminderStart = now;
    if (now - s.waterReminderStart >= displaySeconds) {
      s.lastDrinkTime = now;
      s.waterReminderStart = null;
    }
  } else {
    s.waterReminderStart = null;
  }

  // Carbs reminder: show for displaySeconds, then auto-consume
  if (fuel.carbsDue) {
    if (s.carbsReminderStart === null) s.carbsReminderStart = now;
    if (now - s.carbsReminderStart >= displaySeconds) {
      s.lastEatTime = now;
      s.carbsReminderStart = null;
    }
  } else {
    s.carbsReminderStart = null;
  }

  // Fuel deficit: show for 30 seconds, then eat timer resets
  if (fuel.fuelDeficit) {
    if (s.fuelDeficitStart === null) {
      s.fuelDeficitStart = now;
    }
    if (now - s.fuelDeficitStart >= 30) {
      s.lastEatTime = now;
      s.fuelDeficitStart = null;
    }
  } else {
    s.fuelDeficitStart = null;
  }

  // ---- 7. ENGINE 4: Climb Analysis ----
  var climb = computeClimbAnalysis(s, altitude, speed, distance);
  output.climbDetected = climb.detected ? "1" : "0";
  output.climbGradient = climb.detected ? climb.currentGradient.toFixed(1) : "0";
  output.totalAscent = climb.totalAscent.toString();

  // ---- 8. ENGINE 5: Ride Stress Score (Banister TRIMP) ----
  var stress = computeRideStress(s);
  output.rideStress = stress.value.toString();

  // ---- 9. ENGINE 7: Aerobic Decoupling (Pace/HR Efficiency) ----
  // Track Efficiency Factor = speed/HR ratio to detect decoupling
  // Research: decoupling >5% indicates fatigue/dehydration
  if (hr !== undefined && hr !== null && !isNaN(hr) && hr > 20 && hr < 250 &&
      speedKmh > 3 && speedKmh < 80) {
    var ef = speedKmh / hr; // Efficiency Factor

    if (s.decoupleMidpoint === null && s.totalDurationSamples >= 300) {
      // Set midpoint 5 minutes into the ride
      s.decoupleMidpoint = s.totalDurationSamples;
      // Move first half samples to second half tracking
      s.decoupleSecondHalfSamples = s.decoupleFirstHalfSamples.concat([]);
      s.decoupleFirstHalfSamples = [];
    }

    if (s.decoupleMidpoint === null) {
      // Before midpoint: accumulate first half samples
      s.decoupleFirstHalfSamples.push(ef);
    } else {
      // After midpoint: accumulate second half samples
      s.decoupleSecondHalfSamples.push(ef);
      // Keep max 120 samples (2 min window)
      if (s.decoupleSecondHalfSamples.length > 120) {
        s.decoupleSecondHalfSamples.shift();
      }
    }

    // Keep first half bounded too
    if (s.decoupleFirstHalfSamples.length > 120) {
      s.decoupleFirstHalfSamples = s.decoupleFirstHalfSamples.slice(-120);
    }
  }

  // Calculate decoupling percentage if enough data
  var decouplePct = 0;
  if (s.decoupleSecondHalfSamples.length >= 30 && s.decoupleFirstHalfSamples.length >= 30) {
    var avgEF1 = rollingAvg(s.decoupleFirstHalfSamples);
    var avgEF2 = rollingAvg(s.decoupleSecondHalfSamples);
    if (avgEF1 > 0) {
      decouplePct = Math.round(((avgEF2 / avgEF1) - 1) * 100);
    }
  }

  // ---- 10a. Store output values ----
  output.decouplePct = decouplePct.toString();
  output.vam = (climb.vam || 0).toString();
  
  // Efficiency Factor = speed/HR (higher = more efficient)
  var currentEF = "0";
  if (hr > 0 && hr < 250 && speedKmh > 3 && speedKmh < 80) {
    currentEF = (speedKmh / hr).toFixed(2);
  }
  output.efficiencyFactor = currentEF;
  
  // Cadence Efficiency = HR/cadence (lower = more efficient)
  var cadEff = "0";
  if (cadence !== undefined && cadence !== null && !isNaN(cadence) && cadence > 30 && cadence < 130 && hr > 0 && hr < 250) {
    cadEff = (hr / cadence).toFixed(1);
  }
  output.cadenceEfficiency = cadEff;

  // ---- 10b. ENGINE 9: HR Recovery Tracking ----
  // Tracks peak HR during effort, detects recovery, calculates recovery rate
  computeHRRecovery(s, hr, speedKmh, now);

  // ---- 10c. ENGINE 10: Cumulative Load & Thermal Stress ----
  // Combines drift, duration, TRIMP, recovery to estimate total physiological load
  var cumulativeLoad = computeCumulativeLoad(s, drift.level, stress.value, durationMin, hr, now);
  output.cumulativeStress = cumulativeLoad.toString();

  // ---- 10. ENGINE 8: Pacing Efficiency Index ----
  // Track HR variability as a proxy for pacing steadiness
  // Lower variability = more efficient pacing
  var pacingIndex = 2; // default: moderate
  if (hr !== undefined && hr !== null && !isNaN(hr) && hr > 20 && hr < 250) {
    s.pacingHRSamples.push(hr);
    if (s.pacingHRSamples.length > s.PACING_WINDOW) {
      s.pacingHRSamples.shift();
    }

    if (s.pacingHRSamples.length >= 30) {
      // Calculate coefficient of variation (CV) of HR
      var sum = 0, mean = 0;
      for (var i = 0; i < s.pacingHRSamples.length; i++) sum += s.pacingHRSamples[i];
      mean = sum / s.pacingHRSamples.length;

      var sqSum = 0;
      for (var i = 0; i < s.pacingHRSamples.length; i++) sqSum += (s.pacingHRSamples[i] - mean) * (s.pacingHRSamples[i] - mean);
      var stdDev = Math.sqrt(sqSum / s.pacingHRSamples.length);
      var cv = mean > 0 ? (stdDev / mean) * 100 : 0;

      // Personalized thresholds (age-adjusted)
      if (cv < (s.PACE_STEADY || 5)) pacingIndex = 0;        // STEADY
      else if (cv < (s.PACE_GOOD || 8)) pacingIndex = 1;     // GOOD
      else if (cv < (s.PACE_MODERATE || 12)) pacingIndex = 2; // MODERATE
      else pacingIndex = 3;                                     // ERRATIC
    }
  }
  output.pacingIndex = pacingIndex.toString();

  // ---- 11. ENGINE 6: Real-Time Recommendation ----
  // Check for HR calibration notification (high priority, timed display)
  if (s.calibrationRecTimer > 0) {
    output.recommendation = "24"; // HR CALIBRATED!
    s.calibrationRecTimer--;
  } else {
    // Determine HR recovery code for the recommendation engine
    var hrrCode = 0;
    if (s.hrrRecoveryRate > 0 && s.hrrRecoveryTimer > 0) {
      hrrCode = s.hrrRecoveryRate > 20 ? 30 : (s.hrrRecoveryRate < 10 ? 31 : 0);
    }
    
    output.recommendation = computeRecommendation(s, enduranceCode, drift.level, fuel, climb, stress, decouplePct, pacingIndex, durationMin, currentEF, cadEff, climb.vam, hrrCode, cumulativeLoad).toString();
  }

  // ---- 11b. HR Recovery timer (like code 24) ----
  // Recovery notification has a cooldown timer
  if (s.hrrRecoveryTimer > 0) {
    s.hrrRecoveryTimer--;
  }

  // ---- 12. Multi-Page Navigation (auto-cycle every 8s, 4 pages) ----
  s.pageTimer++;
  if (s.pageTimer >= s.PAGE_INTERVAL) {
    _currentPage = (_currentPage + 1) % (s.PAGE_COUNT || 4);
    s.pageTimer = 0;
  }
}

// -----------------------------------------------------------------------------
// getSummaryOutputs(): Called when exercise ends to provide summary data
// -----------------------------------------------------------------------------
function getSummaryOutputs(input, output) {
  var s = getState();
  // Recompute final values from persistent state
  var enduranceCode = computeEnduranceStatus(s);
  var stress = computeRideStress(s);
  output.enduranceStatus = enduranceCode.toString();
  output.totalAscent = (s.totalAscent || 0).toString();
  output.rideStress = stress.value.toString();
  output.recommendation = "18";
  output.pacingIndex = "2";
  output.calibratedMaxHR = (s.maxHR || 185).toString();
  output.calibratedRestHR = (s.hrRest || 60).toString();
  output.hrRecoveryRate = (s.hrrRecoveryRate || 0).toString();
  output.cumulativeStress = (s.cumulativeStress || 0).toString();
}

// -----------------------------------------------------------------------------
// getUserInterface(): Returns the UI template to display (4 pages)
// -----------------------------------------------------------------------------
function getUserInterface() {
  var templates = ['t', 't2', 't3', 't4'];
  var idx = _currentPage >= 0 && _currentPage < templates.length ? _currentPage : 0;
  return {
    template: templates[idx]
  };
}
