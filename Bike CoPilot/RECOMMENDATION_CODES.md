# Bike Copilot — Öneri Kodları (0–29)

Bu doküman, Bike Copilot Lite uygulamasının gerçek zamanlı öneri motorunda kullanılan tüm kodları, anlamlarını, tetikleyicilerini ve öncelik sıralamasını açıklar.

---

## Öncelik Sistemi

Öneri motoru **karar ağacı** mantığıyla çalışır. Her `evaluate()` çağrısında (≈1 sn) aşağıdaki öncelik sırasına göre **tek bir kod** döndürülür:

| Öncelik | Kategori | Açıklama |
|---------|----------|----------|
| **1a** | Kritik Sağlık | Hayati uyarılar — anında müdahale gerekli |
| **1b** | Verimlilik Düşüşü | Decoupling ile ilgili uyarılar |
| **2** | Acil İhtiyaç | Su/yiyecek zamanı gelmiş |
| **3a** | Pace & Drift | Yorgunluk/kardiyak kayma seviyesi |
| **3b** | Dengesiz Pace | Nabız değişkenliği çok yüksek |
| **3c** | Verimlilik & Kadans | EF, kadans, VAM bazlı geri bildirim |
| **4** | Teknik | Tırmanış tespiti ve eğim bilgisi |
| **5** | Moral | Teşvik edici mesajlar |
| **—** | Varsayılan | Hiçbir koşul eşleşmezse |

---

## Kod Tablosu

<!-- Kod:    Anlam                   Türkçe                Trigger                                          Öncelik -->

| Kod | Anlam | Açıklama | Tetikleyici | Öncelik |
|:---:|-------|----------|-------------|:-------:|
| 0 | **RIDE ON** | İyi gidiyorsun, devam et | Hiçbir uyarı eşleşmezse (varsayılan) | — |
| 1 | **DRINK** | Su iç! | `fuel.waterDue === true` — su molası zamanı geldi | 2 |
| 2 | **EAT** | Ye! | `fuel.carbsDue === true` — yemek zamanı geldi | 2 |
| 3 | **DRINK & EAT** | Hem su iç hem ye! | `fuel.waterDue && fuel.carbsDue` — ikisi de zamanı geldi | 2 |
| 4 | **SLOW DOWN!** | Yavaşla! Kritik efor | `enduranceCode === 3` (CRITICAL — aşırı yorgunluk) | 1a |
| 5 | **CARDIAC DRIFT CRITICAL!** | Kardiyak kayma kritik! | `drift.level === 3` (nabız stabil tempoda sürekli yükseliyor) | 1a |
| 6 | **FUEL DEFICIT!** | Enerji açığı! Acil yemek | `fuel.fuelDeficit === true` (≥90dk yemek yemeden) | 1a |
| 7 | **EASE PACE** | Tempoyu düşür (yorgun) | `enduranceCode === 2` (FATIGUING) + tırmanış yok | 3a |
| 8 | **CLIMB EASIER** | Tırmanışta zorlanıyorsun | `enduranceCode === 2` (FATIGUING) + tırmanış var | 3a |
| 9 | **DRIFT UP** | Yüksek kardiyak kayma | `drift.level === 2` (HIGH — nabız sürekli yükseliyor) | 3a |
| 10 | **DRIFT MOD** | Orta kardiyak kayma | `drift.level === 1` (MODERATE — nabız hafif yükseliyor) | 3a |
| 11 | **STEEP** | Dik tırmanış (>%8) | `climb.detected && gradient > 8%` | 4 |
| 12 | **CLIMB** | Tırmanış (%5-8) | `climb.detected && gradient > 5%` | 4 |
| 13 | **GRADIENT** | Tırmanış (<%5) | `climb.detected && gradient <= 5%` | 4 |
| 14 | **WARM UP** | Isınma modu | `enduranceCode === 0` (FRESH) + `durationMin < 5` | 5 |
| 15 | **GOOD PACE** | İyi tempo | `enduranceCode === 0` (FRESH) + `durationMin >= 5` | 5 |
| 16 | **STRONG** | Güçlüsün! | `enduranceCode === 1` (STABLE) + `durationMin > 120` | 5 |
| 17 | **PACING** | Tempoyu koru | `enduranceCode === 1` (STABLE) + `durationMin <= 120` | 5 |
| 18 | **COMPLETE** | Sürüş tamamlandı | `getSummaryOutputs()` — sürüş sonu özeti | — |
| 19 | **WARM UP** | Isınma (başlangıç) | `onLoad()` varsayılanı — sürüş henüz başlamadı | — |
| 20 | **PACE EFFICIENCY DROPPING!** | Verimlilik düşüyor! | Decoupling `< -%8` (kritik) — aerobik verimlilik kaybı | 1b |
| 21 | **EFFICIENCY DECREASING** | Verimlilik azalıyor | Decoupling `-%5 ile -%8` arası — su içmeyi dene | 1b |
| 22 | **ERRATIC PACE — STEADY UP** | Dengesiz tempo — sabitle | `pacingIndex === 3` (nabız çok değişken) | 3b |
| 23 | **PACE UNSTEADY** | Tempo dengesiz | `pacingIndex === 2` + sürüş >30dk | 3b |
| 24 | **HR CALIBRATED** | KAH kalibre edildi | Kalibrasyon (`hrRest` veya `maxHR` güncellendi) — 6 sn gösterilir | — |
| 25 | **EFFICIENCY LOW** | Verimlilik düşük | `EF < 0.4` (hıza göre KAH çok yüksek) | 3c |
| 26 | **CADENCE HIGH** | Kadans verimsiz | `KAH/kadans > 2.5` (pedal çevirme verimsiz) | 3c |
| 27 | **VAM LOW** | VAM düşük | Tırmanışta `VAM < 300 m/sa` (güç yetmiyor) | 3c |
| 28 | **EFFICIENCY GOOD** | Verimlilik iyi | `EF > 1.0` (hıza göre KAH düşük — tebrik) | 3c |
| 29 | **CADENCE GOOD** | Kadans verimli | `KAH/kadans < 1.5` (pedal çevirme verimli) | 3c |
| 30 | **HR RECOVERY GOOD** | KAH toparlanması iyi | Efor sonrası 30sn'de KAH düşüşü >20 bpm | 3d |
| 31 | **HR RECOVERY POOR** | KAH toparlanması zayıf | Efor sonrası 30sn'de KAH düşüşü <10 bpm — otonom yorgunluk | 3d |
| 32 | **THERMAL LOAD HIGH** | Isıl yük yüksek | Kümülatif yük indeksi >80 (drift+süre+TRIMP+düşük toparlanma) | 3d |
| 33 | **SWEAT LOSS RISING** | Sıvı kaybı artıyor | >60dk sürüş + kümülatif yük >50 — ekstra su iç | 4b |
| 34 | **PERFORMANCE DROP** | Performans düşüyor | >90dk sürüş + kümülatif yük >40 — verimlilik kaybı | 4b |
| 35 | **RECOVERY NEEDED** | Toparlanma gerekli | Kümülatif yük >70 + >120dk sürüş — sürüş sonrası dinlenme şart | 5 |

---

## Kodların Kullanım Yerleri

### Sürüş Sırasında (evaluate)
Kodlar **0–17** ve **20–29** sürüş sırasında `computeRecommendation()` tarafından üretilir. Kod 24 ise doğrudan `calibrateHR()` tarafından override edilir.

### Sürüş Başlangıcı (onLoad)
**Kod 19** — sürüş henüz başlamamışken varsayılan olarak gösterilir.

### Sürüş Sonu (getSummaryOutputs)
**Kod 18** — sürüş bittiğinde özet ekranında gösterilir.

---

## Detaylı Tetikleyici Açıklamaları

### Kod 20–21: Aerobik Decoupling

Aerobik decoupling, sürüşün ilk yarısı ile ikinci yarısı arasındaki **Efficiency Factor (hız/KAH)** değişimini ölçer. Pozitif decoupling = iyileşme, negatif decoupling = verim kaybı.

```
decouplePct = (avgEF2 / avgEF1 - 1) × 100
```

- Kod 20: `decouplePct < -(DECOUPLE_CRITICAL || 8)` — kritik verim kaybı
- Kod 21: `decouplePct < -(DECOUPLE_WARN || 5)` — hafif verim kaybı

Eşikler yaş ve kiloya göre kişiselleştirilir.

### Kod 22–23: Pacing Dengesizliği

Nabız değişkenliği (CV) baz alınarak hesaplanır. Yüksek CV = dengesiz tempo.

```
pacingIndex 0 = STEADY  (CV < %5)
pacingIndex 1 = GOOD    (CV < %8)
pacingIndex 2 = MOD     (CV < %12)
pacingIndex 3 = ERRATIC (CV >= %12)
```

- Kod 22: `pacingIndex === 3`
- Kod 23: `pacingIndex === 2` (sadece sürüş >30dk)

Eşikler yaşa göre kişiselleştirilir.

### Kod 25–26: Anlık Verimlilik

Sürüş anındaki Efficiency Factor ve Kadans Verimliliği'ne bakar.

- **EF = hız(km/s) / KAH** — yüksek = verimli
  - Kod 25: `EF > 0 && EF < 0.4` — KAH hıza göre çok yüksek
  - Kod 28: `EF > 1.0` — hıza göre KAH düşük, tebrik

- **Kadans Verimliliği = KAH / kadans** — düşük = verimli
  - Kod 26: `KAH/kadans > 2.5` — kadans çok verimsiz
  - Kod 29: `KAH/kadans > 0 && < 1.5` — verimli pedal

### Kod 27: VAM Düşük

**VAM** (Velocity Ascended Meters/hour) = tırmanış hızı metre/saat cinsinden.

```
VAM = tırmanış irtifası(m) / tırmanış süresi(saat)
```

Kod 27: Sadece tırmanış sırasında ve `VAM > 0 && VAM < 300` iken tetiklenir.

### Kod 30–31: KAH Toparlanması (HR Recovery)

Yüksek eforlu bir segment bittiğinde (hız < 8 km/s, KAH efor seviyesindeyken) 30 saniye boyunca KAH düşüşü izlenir.

```
recoveryRate = hrrPeakHR - recoveryHR  (30sn sonra)

recoveryRate > 20 bpm → Kod 30 (HR RECOVERY GOOD) — iyi toparlanma
recoveryRate < 10 bpm → Kod 31 (HR RECOVERY POOR) — zayıf toparlanma
```

- Bilimsel dayanak: Cole et al. (1999) — 1 dk KAH toparlanması >22 bpm sağlıklı kabul edilir
- 30sn'lik pencere SuuntoPlus bağlamında pratik bir yaklaşımdır

### Kod 32: Isıl Yük (Thermal Load)

Kardiyak kayma, sürüş süresi, TRIMP ve KAH toparlanmasını birleştiren **kümülatif yük indeksi** hesaplanır:

```
cumulativeLoad = durationScore + driftScore + trimpScore + recoveryPenalty + hrIntensityScore

Kod 32: cumulativeLoad > 80 → THERMAL LOAD HIGH
```

- Yüksek drift + uzun süre + zayıf toparlanma = ısıl stres riski

### Kod 33: Sıvı Kaybı (Sweat Loss)

Uzun sürüşlerde (>60dk) artan kümülatif yük, terle birlikte sıvı ve elektrolit kaybının arttığını gösterir.

- Kod 33: `durationMin > 60 && cumulativeLoad > 50 && < 80`
- Ek su içme hatırlatıcısı olarak çalışır

### Kod 34: Performans Düşüşü
Uzun sürüşlerde (>90dk) kümülatif yükün artması, Efficiency Factor'un ilk 30dk ortalamasına göre düştüğünü işaret eder.

- Kod 34: `durationMin > 90 && cumulativeLoad > 40`

### Kod 35: Toparlanma Gerekli
Çok yüksek kümülatif stres + uzun sürüş. Sürüş sonrası mutlaka dinlenme günü önerilir.

- Kod 35: `cumulativeLoad > 70 && durationMin > 120`

---

## Özel Durum: Kod 24 — HR Kalibrasyon Mesajı

Kalibrasyon mesajı normal öneri motorunun **dışında** çalışır. `calibrateHR()` fonksiyonu `hrRest` veya `maxHR` değerlerinden birini güncellediğinde `calibrationRecTimer = 6` saniye ayarlanır. `evaluate()` her çağrıldığında timer > 0 ise **doğrudan kod 24** yazılır ve timer azalır. Timer sıfırlandığında normal öneri motoru devralır.

---

## Profil Kişiselleştirme Etkisi

Aşağıdaki eşikler kullanıcının yaş, kilo, dinlenik KAH ve maxKAH değerlerine göre otomatik ayarlanır:

| Kod | Motor | Etkilenen Eşik | Yaş | Kilo | Fitness |
|:---:|-------|----------------|:---:|:----:|:-------:|
| 20–21 | Decoupling | DECOUPLE_WARN, DECOUPLE_CRITICAL | ✅ | ✅ | |
| 22–23 | Pacing | PACE_STEADY, GOOD, MODERATE | ✅ | | |
| 30–31 | HR Recovery | maxHR, hrRest (kalibrasyon) | | | ✅ |
| 32–33 | Thermal/Sweat | Drift, TRIMP, HR (kombine) | ✅ | ✅ | ✅ |
| 34–35 | Performance/Recovery | cumulativeLoad, duration | | | ✅ |
| 1–3 | Fuel | DRINK/EAT interval | | ✅ | |
| 4,7–8 | Endurance | FRESH, STABLE, FATIGUE | | | ✅ |
| 5,9–10 | Drift | DRIFT_LOW, MED, HIGH | ✅ | ✅ | |
| 6 | Fuel Deficit | DEFICIT_TIME | | ✅ | |
| 11–13 | Climb | GRADIENT_THRESHOLD | | ✅ | |

---

## Örnek Senaryolar

### Sürüş Başlangıcı (0-5 dk)
```
Kod 19 → WARM UP (onLoad)
Kod 14 → WARM UP (FRESH, <5dk)
Kod 24 → HR CALIBRATED (kalibrasyon yapıldıysa, 6sn)
```

### Tırmanış (30. dk)
```
Kod 11 → STEEP (gradyan >%8)
Kod 27 → VAM LOW (VAM <300)
Kod 12 → CLIMB (gradyan %5-8)
```

### Uzun Sürüş (90. dk)
```
Kod 21 → EFFICIENCY DROP (decoupling -%5)
Kod 1 → DRINK (su molası)
Kod 2 → EAT (yemek molası)
Kod 6 → FUEL DEFICIT (90dk yemek yok)
Kod 33 → SWEAT LOSS RISING (sıvı kaybı artıyor)
Kod 34 → PERFORMANCE DROP (performans düşüyor)
```

### Zorlanma
```
Kod 9 → DRIFT UP (yüksek kardiyak kayma)
Kod 22 → ERRATIC PACE (dengesiz tempo)
Kod 4 → SLOW DOWN! (kritik yorgunluk)
Kod 32 → THERMAL LOAD HIGH (ısıl yük kritik)
```

### Toparlanma (iniş / mola)
```
Kod 30 → HR RECOVERY GOOD (KAH >20 bpm düştü — iyi toparlanma)
Kod 31 → HR RECOVERY POOR (KAH <10 bpm düştü — otonom yorgunluk)
```

### Moral (iyi gidiyor)
```
Kod 28 → EFFICIENCY GOOD (EF >1.0)
Kod 29 → CADENCE GOOD (verimli pedal)
Kod 16 → STRONG (120dk üstü stabil)
```

### Sürüş Sonu
```
Kod 18 → COMPLETE
Kod 35 → RECOVERY NEEDED (çok yüksek yük — dinlenme gerekli)
```
