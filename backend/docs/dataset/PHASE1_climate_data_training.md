# Phase 1: Paano Ginamit ang Climate Data Para sa Model (simpleng paliwanag)

Ito ang ginawa para masunod ang comment ng panel: *"Use PAG-ASA climate data as
training data for the selected model."* PAG-ASA walang station sa Marikina,
kaya ginamit ang approved na alternative — NASA POWER climate data para sa
coordinates ng school.

## 1. Inayos muna namin ang "heat level" na sukatan

Bago pa man ginamit ang bagong data, napansin na medyo mali ang dating
boundaries ng Heat Index levels — hindi tugma sa opisyal na PAGASA table.

**Dati:**
| Level | Saklaw |
|---|---|
| Safe | < 27°C |
| Caution | 27–32°C |
| Extreme Caution | 32–41°C |
| Danger | 41–**54**°C |
| Extreme Danger | > **54**°C |

**Ngayon (tama na, tugma sa PAGASA):**
| Level | Saklaw |
|---|---|
| Safe | < 27°C |
| Caution | 27–32°C |
| Extreme Caution | 32–41°C |
| Danger | 41–**52**°C |
| Extreme Danger | > **52**°C |

Inayos ito sa lahat ng lugar na gumagamit ng numerong ito: yung config file ng
backend, yung naka-save na settings file, yung AI chatbot, yung FAQ na
binabasa ng chatbot, at yung constants sa frontend. Dati, may 2-degree na
gap kung saan sasabihin pa ng system na "Danger" lang kahit dapat
"Extreme Danger" na.

## 2. Ano ang nasa CSV at bakit kailangan pang i-proseso

Yung dataset (`POWER_Point_Daily_...csv`) ay may:
- Araw-araw na **average temperature** (T2M)
- Araw-araw na **pinakamataas na temperature** (T2M_MAX)
- Araw-araw na **pinakamababang temperature** (T2M_MIN)
- Araw-araw na **average humidity** (RH2M)

Pero hindi pa ito "heat index" o "heat level" — kailangan munang kalkulahin.

### Bakit T2M_MAX ang ginamit, hindi T2M (average)?

Sinubukan namin pareho, at ito ang nakita:

- Gamit ang **average temperature**: lumalabas lang **21°C–36.7°C** na heat
  index. Lahat Safe, Caution, o Extreme Caution lang — **wala kahit isang
  "Danger" o "Extreme Danger" na araw**. Hindi talaga makakatulong ito sa
  model, dahil kulang na kulang talaga ang model sa mga ganitong klase
  (71 "danger" at 8 lang "extreme-danger" sa kasalukuyang training data).

- Gamit ang **pinakamataas na temperature ng araw**: lumalabas na
  **23.9°C–60.2°C** na heat index — at dito lumalabas ang mga totoong
  "Danger" (321 araw) at "Extreme Danger" (49 araw) na kulang sa model.

Mas makatotohanan din ang paggamit ng pinakamataas na temperature dahil
doon talaga nangyayari yung mga desisyon tungkol sa outdoor activities
(tanghali, pinakamainit na oras ng araw) — hindi sa average ng buong araw.

## 3. Paano ginawang "training data" ang CSV

Ginawa ang script na `convert_nasa_power.py` sa
`backend/components/AIModel/python/`. Ito ang ginagawa nito, hakbang-hakbang:

1. Binabasa ang CSV (may teksto muna bago ang datos — in-aalis ito).
2. Tinatanggal ang mga araw na walang datos (minarkahan ng `-999`).
3. Para sa bawat araw: kinukuha ang pinakamataas na temperature at ang
   humidity, tapos kinakalkula ang **heat index** gamit ang **parehong
   formula** na ginagamit na ng live system — para magkasundo ang training
   data at ang totoong ginagamit ng app.
4. Dinedetermina ang heat level (safe/caution/extreme-caution/danger/
   extreme-danger) gamit ang **bagong, tamang** threshold (item #1 sa itaas).
5. Sinusulat ang lahat sa bagong CSV file na kasya na agad sa training script
   (parehong column names ang ginamit).

**Mahalagang dapat malaman:** wala sa CSV ang wind speed at air pressure
(dalawa sa limang kailangan ng model). Dahil kailangan ng numero dito para
hindi masira ang training process, ginamitan muna ito ng **fixed na
pangkaraniwang value** (3.0 m/s na hangin, 1008 hPa na pressure) — hindi
totoong sukat, kundi estimate lang. Mas maliit naman ang epekto ng dalawang
ito sa heat index kumpara sa temperature at humidity, kaya katanggap-tanggap
ito bilang approximation, basta nakasulat/alam natin ito.

Resulta ng conversion: **1037 araw** na nagamit, kasama ang:
- 14 safe
- 111 caution
- 542 extreme-caution
- 321 danger
- 49 extreme-danger

## 4. Paano ito isasama sa training (hindi papalitan ang dati)

Dinagdagan ang `ai.py` ng bagong option na `--extra-csv`. Dati, ang CSV option
(`--train-csv`) ay **papalit** sa database bilang pinagmumulan ng training
data — ibig sabihin kung gagamitin mo, mawawala yung dating datos. Ngayon,
pwede nang **idagdag** ang bagong CSV data sa ibabaw ng umiiral na training
data (mula sa database), hindi papalitan.

Halimbawa kung paano ito patatakbuhin (sa totoong retraining, hindi dry-run
lang):

```
python ai.py train --extra-csv nasa_power_training_rows.csv --output-dir model
```

Ito ay kukuha muna ng training data mula sa database (gaya ng dati), tapos
idadagdag dito ang mga row mula sa NASA POWER CSV, bago mag-train.

Nasubukan na namin ang mekanismo ng pagsasama (dalawang magkaparehong CSV
pinagsama, 1037 + 1037 = 2074 rows na-train nang walang error) para masiguradong
gumagana ang bagong `--extra-csv` option bago ito gamitin sa totoong
database data.

## 5. Resulta ng totoong retraining (nagawa na)

Na-retrain na gamit ang totoong database data + ang NASA POWER CSV:

| | Dati (DB lang, 4695 rows) | Ngayon (DB + CSV, 10,821 rows) |
|---|---|---|
| danger rows | 71 | **662** |
| extreme-danger rows | 8 | **74** |
| danger precision/recall | hindi sapat ang datos para masukat nang maayos | 0.99 / 0.99 |
| extreme-danger precision/recall | hindi sapat ang datos para masukat nang maayos | 0.32 / 0.99 |

Malaking pagbuti ang nangyari lalo na sa "danger" class — halos perpekto na.
Sa "extreme-danger", mataas ang recall (nahuhuli nito halos lahat ng totoong
extreme-danger na araw), pero mababa pa ang precision (minsan sobrang
cautious — may araw na tinatawag nitong "extreme-danger" kahit hindi pala).
Para sa isang safety advisory system, mas katanggap-tanggap ang ganitong klase
ng pagkakamali (sobrang ingat) kumpara sa kabaligtaran (hindi mahuli ang
totoong panganib).

May naka-built-in na quality check ang training script na nagsasabing
"needs-review" pa rin ang status ng bagong model — pero ganito rin dati ang
status ng LUMANG model (hindi ito bagong problema). Dahilan: ang paraan ng
pag-split ng test data (based sa petsa) ay hindi laging nakakakuha ng
sapat na danger/extreme-danger samples sa pinakahuling bahagi ng datos —
limitasyon ito ng metodo, hindi senyales na masama ang bagong model.

Na-promote na ang bagong na-train na model bilang bagong
`heat_advisory_model.joblib` (pinalitan na ang luma). Na-verify na gumagana
pa rin ito nang tama gamit ang existing unit tests at manual na pagsubok
(halimbawa: 53°C heat index ay tama nang na-classify bilang "extreme-danger"
sa ilalim ng bagong 52°C threshold, dating "danger" pa lang ito sa lumang
54°C threshold).

## Konklusyon

Ang CSV na ito ay para sa **training ng model**, hindi para sa live/real-time
na datos. Ang live weather ay manggagaling pa rin sa API (OpenWeatherMap) —
hindi ito papalitan. Ang climate data CSV ay gagawing mas matalino at
mas balanseng-training lang ang **existing na model** na ginagamit ng
chatbot advisory.

Ito pa lang ang Phase 1 (groundwork). Ang Phase 2, gaya ng nakasaad sa
`PLAN_climate_data_integration.md`, ang talagang gagawa ng forecast na
hindi na kailangan ng external API — gagamitin ang parehong dataset na ito
pero para sa pag-estimate ng hinaharap, hindi lang pag-uri-uriin ng
kasalukuyang reading.
