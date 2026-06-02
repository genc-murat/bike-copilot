# 🚴 Bike Copilot Lite

**English** | [Türkçe](#tr)

<a id="en"></a>

> Smart cycling copilot — real-time pacing, hydration, nutrition & fatigue management for Suunto watches.
>
> *No power meter required.*

---

## Overview

Bike Copilot Lite is a **SuuntoPlus Sports App** that acts as your real-time cycling copilot. It continuously analyzes heart rate, speed, altitude, cadence, and ride duration to provide actionable recommendations — helping you avoid overexertion, dehydration, under-fueling, and pacing mistakes during long rides.

### How It Works

```
Suunto Watch Sensors → Bike Copilot Engine → 4 Info Pages → Recommendations
     HR, Speed,           Analyze fatigue,       Auto-cycling        30 codes
     Altitude,            drift, climb,          every 8 seconds     (0-29)
     Cadence, Distance    stress, pacing
```

The app answers these questions in real-time:
- Am I riding too hard?
- Am I dehydrating?
- Am I likely to bonk?
- Am I pacing correctly?
- Should I eat? Drink? Slow down?

---

## 6 Engine Architecture

### 1. Endurance Status Engine
Estimates fatigue from HR, duration, elevation, and speed.

| Status | Meaning |
|--------|---------|
| **FRESH** (0) | Low fatigue — good to push |
| **STABLE** (1) | Moderate fatigue — maintain pace |
| **FATIGUING** (2) | High fatigue — ease off |
| **CRITICAL** (3) | Extreme fatigue — slow down immediately |

### 2. Cardiac Drift Detection
Detects cardiovascular drift — HR rising at steady pace (early sign of fatigue, dehydration, or heat stress).

| Level | Drift % | Meaning |
|:-----:|:-------:|---------|
| 0 | < 3% | No drift |
| 1 | 3–5% | Moderate drift — consider hydrating |
| 2 | 5–8% | High drift — ease pace |
| 3 | > 8% | Critical — slow down |

### 3. Fuel Reminder Engine
Weight-adjusted hydration and nutrition timing.

| Reminder | When |
|----------|------|
| 💧 Drink | Every 12–20 min (intensity & weight based) |
| 🍚 Eat | Every 40–60 min (intensity & weight based) |
| ⚠️ Fuel Deficit | ≥ 90 min without eating |

### 4. Climb Analysis Engine
Automatic climb detection with gradient smoothing.

| Metric | Formula |
|--------|---------|
| Gradient | `vertical speed / horizontal speed × 100` |
| VAM | `ascent(m) / time(h)` |
| Detection | 15+ seconds above personalized gradient threshold |

### 5. Ride Stress Score (Banister TRIMP)
Power-meter-free training stress estimation.

$$TRIMP = duration(min) \times HRratio \times 0.64e^{1.92 \times HRratio}$$

$$HRratio = \frac{HR - HRrest}{HRmax - HRrest}$$

| Category | Meaning |
|----------|---------|
| LOW (< 50) | Easy ride |
| MEDIUM (50–100) | Moderate effort |
| HIGH (100–200) | Hard ride |
| EXTREME (> 200) | Very hard — recovery needed |

### 6. Real-Time Recommendation Engine
Priority-based decision tree producing 30 recommendation codes (0–29).

```
Critical Health (1a)  → 4, 5, 6
Efficiency Drop (1b)  → 20, 21
Urgent Needs (2)      → 1, 2, 3
Pace & Drift (3a)     → 7, 8, 9, 10
Erratic Pace (3b)     → 22, 23
Efficiency (3c)       → 25, 26, 27, 28, 29
Technical (4)         → 11, 12, 13
Encouragement (5)     → 14, 15, 16, 17
Default               → 0
```

See [RECOMMENDATION_CODES_EN.md](./RECOMMENDATION_CODES_EN.md) for the full code reference.

---

## 4 Display Pages

Pages auto-cycle every **8 seconds**. Tap to switch manually.

```
   ┌─────────────────────────────────┐
   │  Page 1 (●○○○) — Vital Signs   │
   │  STATUS: STABLE                 │
   │  DRIFT                          │
   │  ♥ 142   1          💧15  🍚45  │
   │  STR 0                          │
   │  HR 185  RST 60                 │
   │  [Recommendation] ● ○ ○ ○       │
   └─────────────────────────────────┘
```

```
   ┌─────────────────────────────────┐
   │  Page 2 (○●○○) — Terrain        │
   │  STATUS: STABLE                 │
   │  ⛰1  ◇2  %4.2                   │
   │        450m                     │
   │  💧15  🍚45                      │
   │  HR 185  RST 60                 │
   │  [Recommendation] ○ ● ○ ○       │
   └─────────────────────────────────┘
```

```
   ┌─────────────────────────────────┐
   │  Page 3 (○○●○) — Effort         │
   │  STATUS: STABLE                 │
   │  TRIMP 145  ◇2                  │
   │     DEC -3%                     │
   │     EF 0.72                     │
   │  HR 185  RST 60                 │
   │  [Recommendation] ○ ○ ● ○       │
   └─────────────────────────────────┘
```

```
   ┌─────────────────────────────────┐
   │  Page 4 (○○○●) — Performance    │
   │  STATUS: STABLE                 │
   │  VAM 850  %4.2                  │
   │     ⚡2.1                        │
   │     ↑450m                       │
   │  HR 185  RST 60                 │
   │  [Recommendation] ○ ○ ○ ●       │
   └─────────────────────────────────┘
```

### Metrics Per Page

| Page | Row 1 | Row 2 | Row 3 | Row 4 | Row 5 |
|:----:|-------|-------|-------|-------|-------|
| **1** Vital Signs | Endurance Status | DRIFT | ♥ HR + Drift level | 💧 Water + 🍚 Carbs timers | STR Stress score |
| **2** Terrain | Endurance Status | ⛰ Climb + ◇ Pacing + % Gradient | ↑ Total Ascent | 💧 Water + 🍚 Carbs timers | HR + RST |
| **3** Effort | Endurance Status | TRIMP + ◇ Pacing | DEC Decouple % | EF Efficiency Factor | HR + RST |
| **4** Performance | Endurance Status | VAM + % Gradient | ⚡ Cadence Efficiency | ↑ Total Ascent | HR + RST |

All pages show the **recommendation code** and **page indicator dots** at the bottom.

---

## Personalized Profile

The app auto-reads your profile from the Suunto watch on every ride:

| Input | Source | Fallback | Range |
|-------|--------|----------|-------|
| Age | `/Fusion/User/Age` | 35 | 10–120 |
| Weight | `/Fusion/User/Weight` | 75 kg | 20–250 |
| Resting HR | `/Fusion/User/RestingHR` | 60 bpm | 30–100 |
| Max HR | `System/User/MaxHR` | 220−age | 100–250 |

### Live HR Calibration

During the first 30 seconds of riding, the system also calibrates from live sensor data:

- **hrRest**: Lowest HR observed while stationary at the start
- **maxHR**: Highest HR observed during the ride (peak tracking + estimation)

When calibration occurs, all zones and thresholds are automatically recomputed and "HR CALIBRATED" is shown for 6 seconds.

### Threshold Personalization

| Threshold | Affected By | Impact |
|-----------|-------------|--------|
| Endurance (FRESH/STABLE/FATIGUE) | Fitness (hrRest) | Fitter → higher thresholds |
| Drift (LOW/MED/HIGH) | Age, Weight | Older/heavier → earlier detection |
| TRIMP (LOW/MED/HIGH) | Weight | Heavier → lower thresholds |
| Pacing (STEADY/GOOD/MOD) | Age | Older → slightly higher CV tolerance |
| Fuel intervals | Weight | Heavier → shorter intervals |
| Climb threshold | Weight | Heavier → earlier detection |
| Decoupling (WARN/CRIT) | Age, Weight | Older/heavier → tighter detection |

---

## Data Sources

### Inputs (from Suunto watch)

| Input | Data Source |
|-------|-------------|
| Duration | `Activity/Move/-1/Duration/Current` |
| HeartRate | `Activity/Move/-1/HeartRate/Current` |
| Speed | `Activity/Move/-1/Speed/Current` |
| Cadence | `Activity/Move/-1/Cadence/Current` |
| Altitude | `Activity/Move/-1/Altitude/Current` |
| Distance | `Activity/Move/-1/Distance/Current` |
| Age | `/Fusion/User/Age` |
| Weight | `/Fusion/User/Weight` |
| RestingHR | `/Fusion/User/RestingHR` |
| MaxHR | `System/User/MaxHR` |

### Outputs (to display pages)

| Output | Page(s) | Description |
|--------|---------|-------------|
| `enduranceStatus` | All | 0=FRESH, 1=STABLE, 2=FATIGUING, 3=CRITICAL |
| `currentHR` | 1 | Current heart rate (bpm) |
| `cardiacDrift` | 1 | Drift level 0–3 |
| `fuelWaterTimer` | 1, 2 | Minutes to next drink (or "NOW") |
| `fuelCarbsTimer` | 1, 2 | Minutes to next eat (or "NOW") |
| `climbDetected` | 2 | 0=OFF, 1=CLIMB |
| `climbGradient` | 2, 4 | Current gradient % |
| `totalAscent` | 2, 4 | Total elevation gain (m) |
| `rideStress` | 1, 3 | Banister TRIMP score |
| `recommendation` | All | Code 0–29 |
| `pacingIndex` | 2, 3 | 0=STEADY, 1=GOOD, 2=MOD, 3=ERRATIC |
| `calibratedMaxHR` | 1, 2, 3, 4 | Calibrated max HR |
| `calibratedRestHR` | 1, 2, 3, 4 | Calibrated resting HR |
| `decouplePct` | 3 | Aerobic decoupling % |
| `efficiencyFactor` | 3 | Speed/HR ratio |
| `vam` | 4 | VAM (m/h) |
| `cadenceEfficiency` | 4 | HR/cadence ratio |

---

## Project Structure

```
Bike CoPilot/
├── manifest.json          # SuuntoPlus app manifest (inputs, outputs, templates)
├── main.js                # Core application logic (all 6 engines)
├── t.html                 # Page 1 — Vital Signs (HR, Drift, Fuel, Stress)
├── t2.html                # Page 2 — Terrain & Climb
├── t3.html                # Page 3 — Effort & Efficiency (TRIMP, Decouple, EF)
├── t4.html                # Page 4 — Performance (VAM, Cadence, Ascent)
├── README.md              # This file (bilingual EN/TR)
├── RECOMMENDATION_CODES.md     # Recommendation codes documentation (TR)
├── RECOMMENDATION_CODES_EN.md  # Recommendation codes documentation (EN)
└── task.md                # Original product specification
```

---

## Requirements

- **Platform:** SuuntoPlus Sports App ecosystem
- **Watch:** Suunto 9 Peak, Suunto Vertical, Suunto Race, or similar
- **Sensors:** HR monitor (chest strap or optical), GPS
- **Optional:** Cadence sensor, speed sensor

No power meter, smart trainer, or cloud services required.

---

## Installation

1. Download the app package or clone this repository
2. Open [SuuntoPlus Editor](https://apizone.suunto.com/)
3. Import the `manifest.json` file
4. Upload `main.js` and template files (t.html, t2.html, t3.html, t4.html)
5. Sync with your Suunto watch
6. Start a cycling workout and select Bike Copilot as your SuuntoPlus app

### Customizing Your Profile

If your watch doesn't provide Age/Weight/RestingHR/MaxHR (or you want to override), edit these defaults in `main.js`:

```javascript
// Inside onLoad() — fallback defaults
age: 35,        // your age
weightKg: 75,   // your weight in kg
hrRest: 60,     // your resting heart rate
maxHR: 185,     // 220 - age (or measured)
```

---

## Scientific Basis

| Feature | Scientific Reference |
|---------|---------------------|
| **Banister TRIMP** | Banister, E.W. (1991). Modeling elite athletic performance. |
| **Aerobic Decoupling** | Coggan, A. (2003). Normalized Power and Intensity Factor. |
| **Cardiac Drift** | Wingo, J.E. (2015). Exercise intensity during prolonged exercise. |
| **VAM** | Ferrari, M. (1994). VAM — cycling performance predictor. |
| **Heart Rate Reserve (Karvonen)** | Karvonen, M.J. (1957). Target HR calculation. |
| **Fuel Timing** | Burke, L.M. (2010). Nutrition for endurance sports. |

---

## Recommendation Codes Quick Reference

| Code | Meaning | Code | Meaning |
|:----:|---------|:----:|---------|
| 0 | RIDE ON | 18 | COMPLETE |
| 1 | DRINK | 19 | WARM UP |
| 2 | EAT | 20 | PACE EFFICIENCY DROPPING! |
| 3 | DRINK & EAT | 21 | EFFICIENCY DECREASING |
| 4 | SLOW DOWN! | 22 | ERRATIC PACE |
| 5 | DRIFT! | 23 | PACE UNSTEADY |
| 6 | FUEL DEFICIT! | 24 | HR CALIBRATED |
| 7 | EASE PACE | 25 | EFFICIENCY LOW |
| 8 | CLIMB EASIER | 26 | CADENCE HIGH |
| 9 | DRIFT UP | 27 | VAM LOW |
| 10 | DRIFT MOD | 28 | EFFICIENCY GOOD |
| 11 | STEEP | 29 | CADENCE GOOD |
| 12 | CLIMB | 30 | HR RECOVERY GOOD |
| 13 | GRADIENT | 31 | HR RECOVERY POOR |
| 14 | WARM UP | 32 | THERMAL LOAD HIGH |
| 15 | GOOD PACE | 33 | SWEAT LOSS RISING |
| 16 | STRONG | 34 | PERFORMANCE DROP |
| 17 | PACING | 35 | RECOVERY NEEDED |

📖 **[Full documentation →](./RECOMMENDATION_CODES_EN.md)**

---

## License

MIT

---

<hr>

<a id="tr"></a>

# 🚴 Bike Copilot Lite — Türkçe

> Akıllı bisiklet yardımcı pilotu — Suunto saatleri için gerçek zamanlı tempo, sıvı, beslenme ve yorgunluk yönetimi.
>
> *Güç ölçer gerektirmez.*

---

## Genel Bakış

**Bike Copilot Lite**, SuuntoPlus Sports App ekosisteminde çalışan, bisiklet sürüşlerinizde size eşlik eden akıllı bir yardımcı pilottur. Kalp atış hızı, hız, irtifa, kadans ve sürüş süresini sürekli analiz ederek, aşırı efor, dehidrasyon, yetersiz beslenme ve tempo hatalarından kaçınmanıza yardımcı olur.

### 6 Motorlu Mimari

| Motor | Görevi |
|-------|--------|
| **1. Endurance Status** | Yorgunluk tahmini (KAH, süre, irtifa, hız) |
| **2. Cardiac Drift** | Kardiyak kayma tespiti (sabit tempoda KAH yükselmesi) |
| **3. Fuel Reminder** | Su ve beslenme hatırlatıcıları (kiloya göre ayarlanır) |
| **4. Climb Analysis** | Otomatik tırmanış tespiti, VAM, gradyan analizi |
| **5. Ride Stress** | Banister TRIMP ile efor skoru (güç ölçersiz) |
| **6. Recommendation** | 30 kodlu öncelikli karar ağacı |

### 4 Sayfa

Sayfalar her **8 saniyede** bir otomatik değişir:

| Sayfa | İçerik |
|:-----:|--------|
| **1** ●○○○ | Vital Signs — KAH, Drift, Su/Yemek, STR |
| **2** ○●○○ | Terrain — Tırmanış, Gradyan, İrtifa, Pacing |
| **3** ○○●○ | Effort — TRIMP, Decouple, EF |
| **4** ○○○● | Performance — VAM, Kadans, Gradyan |

### Kişiselleştirilmiş Profil

Yaş, kilo, dinlenik KAH ve maxKAH değerleriniz Suunto saatinizden **otomatik okunur**. Tüm eşikler (drift, TRIMP, pacing, beslenme aralıkları, tırmanış, decoupling) size özel ayarlanır. Ayrıca sürüş sırasında canlı KAH verisiyle **otomatik kalibrasyon** yapılır.

### 30 Öneri Kodu

Öncelik sırasına göre çalışan karar ağacı:

```
Kritik (1a)     → 4=YAVAŞLA!  5=DRİFT!  6=YAKIT AÇIĞI!
Verim Düşüşü (1b) → 20, 21
Acil (2)        → 1=SU İÇ  2=YE  3=SU+YE
Tempo/Drift (3a)→ 7, 8, 9, 10
Dengesiz (3b)   → 22, 23
Verimlilik (3c) → 25, 26, 27, 28, 29
Teknik (4)      → 11, 12, 13
Moral (5)       → 14, 15, 16, 17
Varsayılan      → 0
```

📖 **[Tüm kodlar için →](./RECOMMENDATION_CODES.md)**

### Proje Dosyaları

```
Bike CoPilot/
├── manifest.json          # SuuntoPlus uygulama manifestosu
├── main.js                # Ana uygulama mantığı (6 motor)
├── t.html                 # Sayfa 1 — Vital Signs
├── t2.html                # Sayfa 2 — Arazi & Tırmanış
├── t3.html                # Sayfa 3 — Efor & Verimlilik
├── t4.html                # Sayfa 4 — Performans
├── README.md              # Bu dosya (İngilizce + Türkçe)
├── RECOMMENDATION_CODES.md     # Öneri kodları dökümantasyonu (TR)
├── RECOMMENDATION_CODES_EN.md  # Öneri kodları dökümantasyonu (EN)
└── task.md                # Orijinal ürün özellik dokümanı
```

### Kurulum

1. SuuntoPlus Editor'a `manifest.json` dosyasını yükleyin
2. `main.js` ve template dosyalarını (t.html–t4.html) ekleyin
3. Suunto saatinizle senkronize edin
4. Bisiklet egzersizi başlatın ve Bike Copilot'u seçin

### Bilimsel Dayanak

| Özellik | Kaynak |
|---------|--------|
| Banister TRIMP | Banister, E.W. (1991) |
| Aerobik Decoupling | Coggan, A. (2003) |
| Kardiyak Kayma | Wingo, J.E. (2015) |
| VAM | Ferrari, M. (1994) |
| Karvonen Formülü | Karvonen, M.J. (1957) |
| Sporcu Beslenmesi | Burke, L.M. (2010) |

---

### Örnek Profil Ayarları

`main.js` içindeki `onLoad()` fonksiyonunda varsayılan değerleri değiştirebilirsiniz:

```javascript
age: 35,        // yaşınız
weightKg: 75,   // kilonuz (kg)
hrRest: 60,     // dinlenik kalp atış hızınız
maxHR: 185,     // maksimum KAH (veya 220 - yaş)
```

---

MIT Lisansı
