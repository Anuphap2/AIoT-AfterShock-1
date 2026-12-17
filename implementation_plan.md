# แผนการออกแบบและพัฒนาระบบ AIoT แจ้งเตือนแผ่นดินไหวและประเมินความเสี่ยงอาฟเตอร์ช็อกด้วย Open Data

## เป้าหมายของระบบ (Goal Description)
พัฒนาระบบต้นแบบ **AIoT (Artificial Intelligence of Things)** ที่เชื่อมต่อกับแหล่งข้อมูลเปิด (Open Data) ด้านแผ่นดินไหวแบบอัตโนมัติ (เช่น **USGS GeoJSON API** และ **กองเฝ้าระวังแผ่นดินไหว กรมอุตุนิยมวิทยา TMD**) เพื่อ:
1. **ติดตามและแจ้งเตือนอัตโนมัติ** เมื่อตรวจพบแผ่นดินไหวที่มีผลกระทบต่อพิกัดเป้าหมาย พร้อมสั่งงานอุปกรณ์ IoT (ไฟสถานะ/เสียงแจ้งเตือน/หน้าจอแสดงผล) และแดชบอร์ด
2. **วิเคราะห์และประเมินความเสี่ยงอาฟเตอร์ช็อก (Aftershock Risk Assessment)** ด้วยแบบจำลองทางแผ่นดินไหววิทยาที่ได้มาตรฐานสากล แสดง **ความน่าจะเป็น (%)**, **ขนาดอาฟเตอร์ช็อกสูงสุดที่คาดการณ์**, และ **ช่วงเวลาที่ควรเฝ้าระวัง (Watch Window)**
3. **คำนวณรัศมีพื้นที่เสี่ยง (Risk Radius)** แบบหลายระดับความรุนแรง (MMI Zones) และรัศมีเขตอาฟเตอร์ช็อก เพื่อแสดงบนแผนที่แบบเรียลไทม์
4. **โหมดจำลองเหตุการณ์ (Simulation Mode)** สำหรับทดสอบการทำงานของระบบ คณิตศาสตร์การประเมินความเสี่ยง และการสั่งงานอุปกรณ์ IoT โดยไม่ต้องรอให้เกิดแผ่นดินไหวจริง

> [!IMPORTANT]
> **ขอบเขตทางวิทยาศาสตร์ (Scientific Disclaimer):** ระบบนี้ใช้สำหรับ **ประเมินความเสี่ยงหลังเกิดแผ่นดินไหวหลัก (Post-Mainshock Forecasting)** เท่านั้น **ไม่ได้ใช้ทำนายวัน เวลา หรือสถานที่เกิดแผ่นดินไหวล่วงหน้าก่อนเกิดเหตุ (Earthquake Prediction)** ซึ่งในทางธรณีฟิสิกส์ปัจจุบันยังไม่สามารถทำนายได้อย่างแม่นยำ

---

## ส่วนที่ 1: กลไกการทำงานของแผ่นดินไหวและอาฟเตอร์ช็อก (How Earthquakes & Aftershocks Work)

### 1.1 แผ่นดินไหวเกิดขึ้นได้อย่างไร?
เปลือกโลกไม่ได้เป็นแผ่นเดียวกันทั้งใบ แต่แบ่งออกเป็นแผ่นเปลือกโลก (Tectonic Plates) และมีแนวรอยเลื่อน (Faults) อยู่ภายใน เมื่อแผ่นเปลือกโลกเคลื่อนที่ชนกัน แยกออกจากกัน หรือเฉือนผ่านกัน แรงเสียดทานจะยึดหินทั้งสองฝั่งไว้ ทำให้เกิดการสะสมพลังงานความเค้น (Elastic Strain Energy) เมื่อแรงสะสมสูงเกินกว่าความแข็งแรงของชั้นหิน หินจะแตกหักและไถลตัวอย่างฉับพลัน (**Elastic Rebound Theory**) ปลดปล่อยพลังงานออกมาในรูปของ **คลื่นไหวสะเทือน (Seismic Waves)**:
- **คลื่นปฐมภูมิ (P-wave):** เคลื่อนที่เร็วที่สุด (~6.0 km/s) อัด-ขยายตามแนวเคลื่อนที่ รู้สึกเหมือนแรงกระแทกเบาๆ สร้างความเสียหายน้อย ใช้เป็นสัญญาณเตือนล่วงหน้าได้
- **คลื่นทุติยภูมิ (S-wave):** เคลื่อนที่ช้ากว่า (~3.5 km/s) สั่นตั้งฉากกับแนวเคลื่อนที่ พาพลังงานสูงกว่าและสร้างความเสียหายหลัก
- **คลื่นพื้นผิว (Surface Waves — Love/Rayleigh):** เดินทางช้าที่สุดแต่มีแอมพลิจูดสูงมาก ทำให้ตึกสูงโยกตัวแรง แม้จะอยู่ห่างจากจุดศูนย์กลางหลายร้อยกิโลเมตร (โดยเฉพาะพื้นที่ชั้นดินอ่อน เช่น กรุงเทพฯ)

### 1.2 อาฟเตอร์ช็อก (Aftershock) ทำงานอย่างไร?
เมื่อเกิด **แผ่นดินไหวหลัก (Mainshock)** การเลื่อนตัวของรอยเลื่อนไม่ได้ทำให้ความเค้นทั้งหมดหายไปทันที แต่จะเกิดกระบวนการ **การถ่ายโอนความเค้น (Coulomb Stress Transfer)** ไปยังบริเวณขอบของแนวรอยเลื่อนที่เพิ่งขาด และรอยเลื่อนข้างเคียง ทำให้เกิดแผ่นดินไหวตามมาเป็นชุดเรียกว่า **อาฟเตอร์ช็อก (Aftershocks)**

```mermaid
flowchart TD
    A["การสะสมแรงเค้นตามรอยเลื่อน (Tectonic Stress)"] --> B["หินแตกและไถลฉับพลัน: แผ่นดินไหวหลัก (Mainshock)"]
    B --> C["ปลดปล่อยคลื่น P-wave และ S-wave (สร้างแรงสั่นสะเทือนตามระยะทาง)"]
    B --> D["ถ่ายโอนความเค้นไปยังขอบรอยเลื่อนข้างเคียง (Stress Redistribution)"]
    D --> E["เกิดอาฟเตอร์ช็อกถี่มากในช่วงนาที-ชั่วโมงแรก"]
    E --> F["อัตราการเกิดลดลงแบบ Power-Law ตามเวลา (Omori-Utsu Law)"]
    F --> G["ความเค้นกลับสู่สมดุลใหม่ (อัตราเข้าใกล้ระดับปกติของพื้นที่)"]
```

### 1.3 กฎธรรมชาติ 4 ข้อที่ควบคุมอาฟเตอร์ช็อก (หัวใจของระบบเรา)
1. **เวลา (Temporal Decay — Modified Omori-Utsu Law):** อาฟเตอร์ช็อกจะเกิดถี่ที่สุดในชั่วโมงและวันแรกหลัง Mainshock แล้วค่อยๆ ลดลงแบบยกกำลังผกผัน (Power-Law) เช่น วันที่ 10 จะมีอัตราการเกิดน้อยกว่าวันที่ 1 ประมาณ 10 เท่า
2. **ขนาด (Magnitude Scaling — Gutenberg-Richter Law):** อาฟเตอร์ช็อกขนาดเล็กจะเกิดบ่อยกว่าขนาดใหญ่เสมอ ทุกๆ ขนาดที่ลดลง 1.0 หน่วย จำนวนครั้งจะเพิ่มขึ้นประมาณ 10 เท่า (เช่น อาฟเตอร์ช็อก M4.0 จะเกิดบ่อยกว่า M5.0 ราว 10 เท่า)
3. **ขนาดใหญ่สุดที่มักเกิดขึ้น (Båth's Law):** โดยเฉลี่ย อาฟเตอร์ช็อกลูกที่ใหญ่ที่สุดจะมีขนาดเล็กกว่า Mainshock ประมาณ **1.2 หน่วย** (เช่น Mainshock M6.5 มักมีอาฟเตอร์ช็อกใหญ่สุดราว M5.3) *อย่างไรก็ตาม มีโอกาสราว 5% ที่ลูกตามมาจะมีขนาดใหญ่กว่าลูกแรก ซึ่งหากเกิดขึ้น เราจะเรียกเหตุการณ์แรกย้อนหลังว่า Foreshock และเรียกเหตุการณ์ที่ใหญ่กว่านั้นว่า Mainshock ใหม่*
4. **พื้นที่ (Spatial Clustering):** อาฟเตอร์ช็อกส่วนใหญ่จะเกิดกระจุกตัวอยู่ภายในและรอบๆ **แนวรอยเลื่อนที่แตกหัก** ของ Mainshock (ความยาวรอยเลื่อนสัมพันธ์โดยตรงกับขนาด Mainshock)

---

## ส่วนที่ 2: ชุดสูตรคำนวณที่ใช้ได้จริงและแม่นยำตามมาตรฐานสากล (Verified Seismological Formulas)

ชุดสมการด้านล่างนี้คือมาตรฐานเดียวกับที่ **USGS (U.S. Geological Survey)** ใช้ในระบบจริงอย่าง **Operational Aftershock Forecasting (OAF)** และ **ShakeMap** โดยเลือกใช้สมการแบบ Closed-Form ที่คำนวณได้ทันทีแบบเรียลไทม์บน Server/Edge

---

### สูตรที่ 1: แบบจำลองทำนายความน่าจะเป็นอาฟเตอร์ช็อก (Reasenberg–Jones 1989 / USGS OAF Model)
รวมกฎ **Modified Omori–Utsu** (การลดลงตามเวลา) เข้ากับกฎ **Gutenberg–Richter** (การกระจายตัวตามขนาด)

#### 1.1 อัตราการเกิดอาฟเตอร์ช็อก ณ เวลา $t$ (Events per Day)
สำหรับอาฟเตอร์ช็อกที่มีขนาดตั้งแต่ $M_c$ ขึ้นไป หลังเกิด Mainshock ขนาด $M_m$:

$$\lambda(t, M \ge M_c) = 10^{a + b(M_m - M_c)} \cdot (t + c)^{-p}$$

#### 1.2 จำนวนอาฟเตอร์ช็อกที่คาดว่าจะเกิดในช่วงเวลา $[T_1, T_2]$ (วันหลังเกิด Mainshock)
อินทิเกรต $\lambda(t)$ จาก $T_1$ ถึง $T_2$ (ได้สูตรปิด ใช้งานในโค้ดได้ทันทีโดยไม่ต้องใช้ numerical integration):

$$N(T_1, T_2; M \ge M_c) = \begin{cases} 10^{a + b(M_m - M_c)} \cdot \dfrac{(T_2 + c)^{1 - p} - (T_1 + c)^{1 - p}}{1 - p} & \text{เมื่อ } p \neq 1 \\[12pt] 10^{a + b(M_m - M_c)} \cdot \ln\!\left(\dfrac{T_2 + c}{T_1 + c}\right) & \text{เมื่อ } p = 1 \end{cases}$$

#### 1.3 ความน่าจะเป็นที่จะเกิดอาฟเตอร์ช็อกอย่างน้อย 1 ครั้ง (Non-homogeneous Poisson Process)
แปลงจำนวนคาดการณ์ $N$ เป็นเปอร์เซ็นต์ความน่าจะเป็น ($0\%$ ถึง $100\%$):

$$P(\text{At least 1 event } M \ge M_c \text{ in } [T_1, T_2]) = 1 - e^{-N(T_1, T_2; M \ge M_c)}$$

#### พารามิเตอร์มาตรฐาน (Generic Regional Parameters)
| พารามิเตอร์ | ความหมาย | ค่ามาตรฐาน Active Crustal (Reasenberg & Jones, 1989) | ค่ามาตรฐาน Subduction / Global (Page et al., 2016) |
| :--- | :--- | :---: | :---: |
| **$a$** | ค่าประสิทธิภาพการเกิดอาฟเตอร์ช็อก (Productivity) | `-1.67` | `-2.15` (ช่วง `-2.02` ถึง `-2.34`) |
| **$b$** | อัตราส่วนแผ่นดินไหวเล็กต่อใหญ่ (Gutenberg-Richter) | `0.91` | `1.00` |
| **$p$** | อัตราการลดลงตามเวลา (Decay exponent) | `1.08` | `0.81` |
| **$c$** | ค่าชดเชยเวลาเริ่มต้น (หน่วย: วัน) | `0.05` (≈ 72 นาที) | `0.018` (≈ 26 นาที) |

> [!TIP]
> **สำหรับประเทศไทยและประเทศเพื่อนบ้าน (เมียนมา ลาว อินโดนีเซีย):**
> - รอยเลื่อนบนบก (Active Shallow Crustal เช่น รอยเลื่อนภาคเหนือ รอยเลื่อนสะกายเมียนมา): แนะนำใช้ชุด **Active Crustal ($a=-1.67, b=0.91, p=1.08, c=0.05$)** เป็นค่าเริ่มต้น (Prior)
> - เขตมุดตัวทะเลอันดามัน/สุมาตรา (Subduction Zone): ใช้ชุด **Subduction ($a=-2.15, b=1.0, p=0.81, c=0.018$)**
> - และใช้ **Bayesian Updating** ในส่วน AI Engine ปรับค่า $a$ อัตโนมัติเมื่อ Open Data รายงานอาฟเตอร์ช็อกจริงเข้ามาใน 1–6 ชั่วโมงแรก!

---

### สูตรที่ 2: การประเมินขนาดอาฟเตอร์ช็อกสูงสุดและช่วงเวลาที่ควรเฝ้าระวัง (Båth's Law & Watch Window)

#### 2.1 ขนาดอาฟเตอร์ช็อกใหญ่สุดที่คาดการณ์ (Båth's Law)
$$M_{\text{max, expected}} = M_m - 1.2$$
*(ใช้แสดงข้อความเตือน เช่น "หากเกิด Mainshock M6.3 ควรเตรียมรับมืออาฟเตอร์ช็อกสูงสุดที่อาจเกิดขึ้นได้ราว M5.1")*

#### 2.2 การคำนวณระยะเวลาเฝ้าระวังอัตโนมัติ (Dynamic Watch Window)
หาจำนวนวัน $T_{\text{watch}}$ ที่อัตราการเกิดอาฟเตอร์ช็อกขนาดที่มีนัยสำคัญ (เช่น $M_{\text{target}} = 4.0$ หรือ $M_{\text{target}} = \max(3.5, M_m - 2.0)$) จะลดลงจนต่ำกว่าเกณฑ์เฝ้าระวัง $\lambda_{\text{safe}}$ (เช่น $0.05$ ครั้ง/วัน หรือโอกาส $< 5\%$ ต่อวัน):

$$T_{\text{watch}} = \max\!\left(0,\; \left(\frac{10^{a + b(M_m - M_{\text{target}})}}{\lambda_{\text{safe}}}\right)^{1/p} - c\right)$$

นอกจากนี้ ระบบจะรายงานความน่าจะเป็นแบบมาตรฐาน USGS ใน 3 กรอบเวลาหลัก:
- **24 ชั่วโมงแรก ($[0, 1]$ วัน):** ช่วงวิกฤตสูงสุด (Critical Watch)
- **7 วันแรก ($[0, 7]$ วัน):** ช่วงเฝ้าระวังสูง (High Watch)
- **30 วันแรก ($[0, 30]$ วัน):** ช่วงเฝ้าระวังต่อเนื่อง (Extended Monitoring)

---

### สูตรที่ 3: ระยะห่างจากศูนย์กลางแผ่นดินไหว (Haversine & Hypocentral Distance)

เมื่อได้รับพิกัดแผ่นดินไหว $(\phi_1, \lambda_1)$, ความลึก $d$ (km) และพิกัดผู้ใช้งาน/อุปกรณ์ IoT $(\phi_2, \lambda_2)$:

#### 3.1 ระยะทางผิวโลก (Epicentral Distance — Haversine Formula)
$$a_h = \sin^2\!\left(\frac{\Delta \phi}{2}\right) + \cos(\phi_1)\cos(\phi_2)\sin^2\!\left(\frac{\Delta \lambda}{2}\right)$$
$$R_{\text{epi}} = 2 R_{\oplus} \arcsin\!\left(\sqrt{a_h}\right) \quad \text{โดย } R_{\oplus} = 6371.0\text{ km}$$

#### 3.2 ระยะทางจริงจากจุดกำเนิดใต้ดิน (Hypocentral Distance)
$$R_{\text{hyp}} = \sqrt{R_{\text{epi}}^2 + d^2}$$

*(การใช้ $R_{\text{hyp}}$ แทน $R_{\text{epi}}$ สำคัญมาก เพราะแผ่นดินไหว M6.0 ที่ความลึก 10 km ก่อความเสียหายรุนแรงกว่า M6.0 ที่ความลึก 150 km อย่างมหาศาล)*

---

### สูตรที่ 4: การคำนวณรัศมีพื้นที่เสี่ยง (Dual-Layer Risk Radius)
เพื่อให้ระบบมีความแม่นยำและตอบโจทย์การใช้งานจริง ต้องแยก "รัศมี" ออกเป็น 2 ประเภทที่ชัดเจน:

#### 4.1 รัศมีเขตเกิดอาฟเตอร์ช็อก (Aftershock Zone Radius — Wells & Coppersmith, 1994)
ประเมินความยาวรอยเลื่อนใต้ดินที่แตกหัก (Subsurface Rupture Length, $\text{RLD}$ หน่วย km) สำหรับทุกประเภทรอยเลื่อน:

$$\text{RLD} = 10^{-2.44 + 0.59 \cdot M_m}$$

USGS กำหนดรัศมีเขตอาฟเตอร์ช็อกรอบศูนย์กลางแผ่นดินไหวหลักไว้ที่:
$$R_{\text{aftershock\_zone}} = \max\!\left(15,\; 1.5 \times \text{RLD}\right) \text{ km}$$
*(ใช้เพื่อ: (1) แสดงวงพื้นที่ที่มีโอกาสเกิดศูนย์กลางอาฟเตอร์ช็อก และ (2) ใช้คัดกรองเหตุการณ์ใหม่จาก Open Data ว่าอยู่ในเขตอาฟเตอร์ช็อกของ Mainshock เดิมหรือไม่)*

#### 4.2 รัศมีแรงสั่นสะเทือนและความเสี่ยงภัย (Shaking Intensity Radius — Allen, Wald & Worden, 2012 Global IPE)
สมการทำนายระดับความรุนแรงการสั่นสะเทือน **Modified Mercalli Intensity (MMI)** มาตรฐานโลกที่ใช้ใน USGS ShakeMap:

$$R_m = \max\!\left(0,\; -0.209 + 2.042 \, e^{M_m - 5}\right)$$

$$I(M_m, r) = 2.085 + 1.428 M_m - 1.402 \ln\!\left(\sqrt{r^2 + R_m^2}\right) + \begin{cases} 0 & \text{เมื่อ } r < 50\text{ km} \\ 0.078 \ln\!\left(\dfrac{r}{50}\right) & \text{เมื่อ } r \ge 50\text{ km} \end{cases} + S_{\text{site}}$$

โดย:
- $r = R_{\text{hyp}} = \sqrt{R_{\text{epi}}^2 + d^2}$ (หน่วย km)
- $S_{\text{site}}$ = ค่าขยายสัญญาณชั้นดิน (Site Amplification): `0.0` สำหรับดินปกติ/หินแข็ง, `+0.5` ถึง `+1.0` สำหรับชั้นดินอ่อนมาก (เช่น แอ่งดินอ่อนกรุงเทพฯ)

**การคำนวณรัศมีวงกลมพื้นที่เสี่ยงบนแผนที่ ($R_{\text{epi}}$ สำหรับแต่ละระดับ MMI):**
เนื่องจาก $I(M_m, r)$ เป็นฟังก์ชันลดลงตาม $r$ อย่างต่อเนื่อง เราสามารถใช้ **Binary Search** (ใช้เวลา $< 0.05\text{ ms}$) หาค่า $r_{\text{hyp}}$ ที่ทำให้ $I(M_m, r_{\text{hyp}}) = I_{\text{threshold}}$ แล้วแปลงเป็นรัศมีบนแผนที่:
$$R_{\text{risk}} = \begin{cases} \sqrt{r_{\text{hyp}}^2 - d^2} & \text{ถ้า } r_{\text{hyp}} > d \\ 0 & \text{ถ้า } r_{\text{hyp}} \le d \end{cases}$$

| ระดับพื้นที่เสี่ยง | เกณฑ์ MMI | ความหมายของแรงสั่นสะเทือน | สีบนแผนที่ / LED IoT | ตัวอย่างรัศมี (M6.3, ลึก 10 km, ดินปกติ) |
| :--- | :---: | :--- | :---: | :---: |
| **เสี่ยงสูง (High Risk / Damage)** | $\ge 6.0$ (VI) | สั่นรุนแรง สิ่งของหล่น อาคารอาจร้าว | สีแดง (Red + Buzzer ดังต่อเนื่อง) | ~26 km |
| **เสี่ยงปานกลาง (Moderate / Alert)** | $\ge 4.5$ (IV–V) | รู้สึกชัดเจน กระจก/ประตูสั่น ควรหลบภัย | สีส้ม (Orange + Buzzer เตือนเป็นจังหวะ) | ~96 km |
| **พื้นที่รับรู้แรงสั่นสะเทือน (Felt / Watch)** | $\ge 3.0$ (III) | รู้สึกได้ในอาคาร ตึกสูงอาจโยกตัว | สีเหลือง (Yellow + แจ้งเตือนหน้าจอ) | ~318 km |

---

### สูตรที่ 5: สูตรเสริมด้าน AIoT, เวลาเดินทางของคลื่น และ AI Adaptive Engine

#### 5.1 เวลาเดินทางของคลื่นแผ่นดินไหว (Wave Arrival Time)
$$t_P = \frac{R_{\text{hyp}}}{6.0}\text{ วินาที}, \qquad t_S = \frac{R_{\text{hyp}}}{3.5}\text{ วินาที}$$
$$\text{Warning Lead Time } (\Delta t_{S-P}) = R_{\text{hyp}} \left(\frac{1}{3.5} - \frac{1}{6.0}\right) \approx 0.119 \times R_{\text{hyp}}\text{ วินาที}$$

#### 5.2 พลังงานที่ปลดปล่อย (Gutenberg-Richter Energy)
$$E = 10^{1.5 M_m + 4.8} \text{ Joules}$$

#### 5.3 ส่วน "AI" ใน AIoT — อัลกอริทึม 3 ชั้นที่ใช้ได้จริง (ไม่ใช่แค่คำโฆษณา)
1. **Bayesian Adaptive Aftershock Updating (Online Learning):**
   - เมื่อเกิด Mainshock ระบบใช้ค่า Prior $a_0 \sim \mathcal{N}(\mu_a, \sigma_a^2)$ (เช่น $\mu_a = -1.67, \sigma_a = 0.45$)
   - เมื่อเวลาผ่านไปและ Open Data รายงานอาฟเตอร์ช็อกจริงจำนวน $n_{\text{obs}}$ ครั้งที่มีขนาด $\ge M_{\text{cat}}$ ในช่วง $[0, t_{\text{now}}]$ ระบบคำนวณ Posterior ของ $a$ เพื่อปรับค่าพยากรณ์ให้แม่นยำเฉพาะเหตุการณ์นั้นๆ (เช่น ถ้าแผ่นดินไหวครั้งนี้มีอาฟเตอร์ช็อกถี่กว่าปกติ ความน่าจะเป็นจะปรับสูงขึ้นอัตโนมัติ):
     $$L(a \mid n_{\text{obs}}) \propto \text{Poisson}\!\left(n_{\text{obs}} \;\middle|\; \Lambda(a)\right) \cdot \mathcal{N}(a \mid \mu_a, \sigma_a^2)$$
     *(คำนวณบนกริด $a \in [-3.5, 0.0]$ ความละเอียด 0.05 ใช้เวลาไม่ถึง 1 ms!)*
2. **Mainshock vs. Aftershock Clustering (Spatio-Temporal Window — Gardner & Knopoff / Wells-Coppersmith):**
   - จัดกลุ่มเหตุการณ์ใหม่จาก Open Data อัตโนมัติว่า: เป็น **Mainshock ใหม่**, เป็น **Aftershock ของเหตุการณ์เดิม** (อยู่ในรัศมี $R_{\text{aftershock\_zone}}$ และภายใน $T_{\text{watch}}$), หรือเป็น **Foreshock Escalation** (เกิดลูกใหม่ใหญ่กว่าเดิม → ยกระดับเป็น Mainshock ใหม่ทันที)
3. **Edge Vibration Confirmation (STA/LTA — Optional สำหรับบอร์ด IoT ที่มีเซนเซอร์ MPU6050/ADXL345):**
   - คำนวณอัตราส่วน Short-Term Average ต่อ Long-Term Average ของความเร่งสุทธิ $a_{\text{net}} = |\sqrt{a_x^2 + a_y^2 + a_z^2} - g|$:
     $$\text{STA/LTA}(t) = \frac{\frac{1}{N_S}\sum_{i=0}^{N_S-1} |a_{\text{net}}(t-i)|}{\frac{1}{N_L}\sum_{i=0}^{N_L-1} |a_{\text{net}}(t-i)|}$$
   - ถ้า $\text{STA/LTA} > \text{Threshold}$ (เช่น `3.5`) ร่วมกับสัญญาณจาก Open Data จะช่วยยืนยันแรงสั่นสะเทือน ณ จุดติดตั้งอุปกรณ์จริง

---

## ส่วนที่ 3: สถาปัตยกรรมระบบที่เสนอ (Proposed AIoT System Architecture)

```mermaid
flowchart LR
    subgraph OpenData["แหล่งข้อมูลเปิด (Open Data)"]
        USGS["USGS GeoJSON API (Real-time 1 min)"]
        TMD["TMD Thailand RSS/XML (กองเฝ้าระวังแผ่นดินไหว)"]
    end

    subgraph Core["AIoT Backend & Seismic Engine (Python / FastAPI)"]
        Ingest["Data Poller & Deduplicator"]
        Sim["Simulation Engine (Scenario + Historical Replay + Time-Lapse)"]
        Math["Seismic Risk Engine (RJ89, Allen12 IPE, Wells94, Bayesian)"]
        Alert["Alert Rule Engine & Risk Classifier"]
    end

    subgraph Outputs["การแสดงผลและการแจ้งเตือน (Dashboard & IoT)"]
        Web["Web Dashboard (Leaflet Map, Decay Chart, Probability Cards)"]
        MQTT["MQTT Broker / WebSocket"]
        IoT["IoT Alert Node (ESP32 + LED/Buzzer/OLED หรือ Virtual IoT Panel)"]
    end

    USGS --> Ingest
    TMD --> Ingest
    Ingest --> Math
    Sim --> Math
    Math --> Alert
    Alert --> Web
    Alert --> MQTT
    MQTT --> IoT
```

### โครงสร้างโปรเจกต์ต้นแบบที่แนะนำ (Proposed Project Structure)
*(จะสร้างใน `C:\Users\KPG_G\.gemini\antigravity\scratch\aiot-earthquake-aftershock` หรือโฟลเดอร์ที่คุณระบุหลังอนุมัติแผน)*

#### [NEW] `backend/` — Seismic Analytics & Open Data Engine (Python + FastAPI)
- `seismic/models.py`: โครงสร้างข้อมูล Earthquake Event, Aftershock Forecast, Risk Zones, Site Config
- `seismic/aftershock.py`: สูตร Reasenberg-Jones (1989) + Page et al. (2016), Closed-form Integral, Poisson Probability, Båth's Law, Dynamic Watch Window และ Bayesian Updating
- `seismic/attenuation.py`: Haversine, Hypocentral Distance, Wells & Coppersmith (1994) Aftershock Zone, Allen et al. (2012) Global IPE + Binary Search Risk Radius Solver, P/S Wave Arrival Time
- `seismic/clustering.py`: อัลกอริทึมจัดกลุ่ม Mainshock / Aftershock / Foreshock Escalation
- `ingestion/open_data.py`: ตัวดึงข้อมูลอัตโนมัติจาก USGS GeoJSON (`all_hour.geojson` / `all_day.geojson`) และ TMD Thailand (`rss_tmd.xml`) พร้อมระบบ Deduplication
- `simulation/simulator.py`: โหมดจำลองเหตุการณ์ (Custom Parameter + Preset เหตุการณ์จริง เช่น แม่ลาว เชียงราย M6.3 ปี 2557, เมียนมา M7.7 ปี 2568 + Fast-forward จำลองอาฟเตอร์ช็อกตามเวลาเพื่อทดสอบ Bayesian Update)
- `iot/dispatcher.py`: ส่งคำสั่งแจ้งเตือนผ่าน MQTT (รองรับทั้งบอร์ด ESP32 จริงและ Virtual IoT Device บนเว็บผ่าน WebSocket)

#### [NEW] `frontend/` — AIoT Command Dashboard (React + Vite + Tailwind + Leaflet + Recharts)
- **Live Seismic Map:** แสดงจุดศูนย์กลางแผ่นดินไหว, พิกัดผู้ใช้/โหนด IoT, วงรัศมีเสี่ยง 3 ระดับ (MMI VI / IV.5 / III) และวงเขตอาฟเตอร์ช็อก
- **Aftershock Forecast Panel:** แสดงความน่าจะเป็น ($P \ge M3, M4, M5$) ในช่วง 24 ชม. / 7 วัน / 30 วัน, ขนาดสูงสุดที่คาด (Båth's Law), นาฬิกานับถอยหลัง Watch Window และกราฟ Omori-Utsu Decay Curve
- **Simulation Control Center:** ปรับ Magnitude, Depth, พิกัด, ประเภทรอยเลื่อน/ชั้นดิน, เลือก Preset เหตุการณ์จริง และกดปุ่ม "จำลองอาฟเตอร์ช็อกลูกถัดไป" เพื่อเห็น Bayesian Updating ทำงานสดๆ
- **Virtual IoT Node Panel:** จำลองหน้าจอ OLED, ไฟ LED สถานะ 4 ระดับ (Normal / Watch / Alert / Critical), และเสียงเตือนผ่าน Web Audio API แบบเดียวกับบอร์ด ESP32

#### [NEW] `firmware/` — โค้ดต้นแบบสำหรับบอร์ด IoT จริง (ESP32 Arduino/PlatformIO)
- `esp32_alert_node.ino`: เชื่อมต่อ Wi-Fi + MQTT รับ JSON Alert Payload จาก Backend เพื่อขับ LED RGB, Buzzer, หน้าจอ OLED (และโค้ดเสริมสำหรับเซนเซอร์ MPU6050 STA/LTA หากต้องการต่อเพิ่ม)

---

## ส่วนที่ 4: คำถามเพื่อยืนยันรายละเอียดก่อนเริ่มลงมือ (Open Questions & User Review Required)

> [!WARNING]
> **กรุณาแจ้งรายละเอียดเพิ่มเติมด้านล่างนี้ก่อนเริ่มพัฒนาโค้ด เพื่อให้ระบบต้นแบบตรงกับเป้าหมายและอุปกรณ์ที่คุณมีอยู่จริง:**

1. **ฮาร์ดแวร์ IoT ที่มีอยู่จริง:** คุณมีบอร์ด IoT จริงที่ต้องการเชื่อมต่อด้วยไหม (เช่น **ESP32 / ESP8266 / Raspberry Pi** พร้อมเซนเซอร์ **MPU6050 / ADXL345** หรือเฉพาะ **LED + Buzzer + OLED**) หรือต้องการให้ทำ **Virtual IoT Simulator** บนหน้าเว็บควบคู่กับโค้ดตัวอย่างสำหรับ ESP32?
2. **พิกัดพื้นที่เป้าหมาย (Target Location):** ต้องการให้ค่าเริ่มต้นของระบบโฟกัสที่ประเทศไทย (เช่น เชียงราย/เชียงใหม่ หรือ กรุงเทพฯ ที่ต้องคิดผลขยายสัญญาณชั้นดินอ่อน $S_{\text{site}}$) หรือให้ผู้ใช้ปักหมุดเลือกพิกัดเองได้อิสระ?
3. **ช่องทางการแจ้งเตือน (Notification Channels):** นอกจากหน้า Dashboard และอุปกรณ์ IoT (MQTT/WebSocket) แล้ว ต้องการเชื่อมต่อการแจ้งเตือนเพิ่มเติม เช่น **Telegram Bot**, **Discord Webhook**, หรือ **Web Push** ด้วยหรือไม่?
4. **Tech Stack ที่ถนัด:** ต้องการให้พัฒนา Backend เป็น **Python (FastAPI)** + Frontend **React/Next.js** (แนะนำ เพราะเขียนสูตรคณิตศาสตร์/AI และทดสอบได้สะอาดมาก) หรืออยากใช้ **Node.js / TypeScript** ล้วน?

---

## ส่วนที่ 5: แผนการตรวจสอบความถูกต้อง (Verification Plan)

### การทดสอบอัตโนมัติ (Automated Unit & Numerical Tests)
จะใช้ `pytest` ตรวจสอบความแม่นยำของสูตรทุกตัวเทียบกับค่ามาตรฐานจากเปเปอร์และ USGS:
1. **Reasenberg-Jones Integral & Probability Test:**
   - ตรวจสอบกรณี $p \ne 1$ และกรณีขอบ $p = 1$ ให้ต่อเนื่องกัน
   - ทดสอบ Mainshock $M_m = 6.5$ ด้วยพารามิเตอร์มาตรฐาน California ($a=-1.67, b=0.91, p=1.08, c=0.05$) ตรวจสอบว่าความน่าจะเป็น 7 วันของ $M \ge 5.0$ และ $M \ge 4.0$ อยู่ในช่วงเดียวกับตารางมาตรฐาน USGS OAF
   - ตรวจสอบกฎความสอดคล้อง: $P(24\text{h}) \le P(7\text{d}) \le P(30\text{d})$ และ $P(M \ge 5) \le P(M \ge 4) \le P(M \ge 3)$ เสมอ
2. **Bayesian Updating Test:**
   - จำลองการป้อนอาฟเตอร์ช็อกจริงจำนวนมากกว่าค่าเฉลี่ย → ค่า Posterior $\hat{a}$ และความน่าจะเป็นต้องปรับ **เพิ่มขึ้น** อย่างมีนัยสำคัญ
   - จำลองกรณีเงียบสงบไม่มีอาฟเตอร์ช็อกเลยใน 24 ชม. → ค่า Posterior $\hat{a}$ ต้องปรับ **ลดลง**
3. **Allen et al. (2012) IPE & Risk Radius Test:**
   - ตรวจสอบค่า MMI ที่ $M=6.0, d=10\text{ km}$: ที่จุดศูนย์กลางต้องได้ $\text{MMI} \approx 7.2$, ที่ $100\text{ km}$ ได้ $\approx 4.25$, ที่ $300\text{ km}$ ได้ $\approx 2.8$
   - ตรวจสอบกรณีแผ่นดินไหวลึกมาก ($d = 150\text{ km}$) รัศมีโซนแดง (MMI VI) ต้องหดลงเป็น `0 km` อย่างถูกต้อง
   - ตรวจสอบ Binary Search Invert: นำค่ารัศมี $R_{\text{risk}}$ ที่คำนวณได้กลับไปแทนใน $I(M, \sqrt{R_{\text{risk}}^2 + d^2})$ ต้องได้ค่าเท่ากับ $I_{\text{threshold}} \pm 0.01$
4. **Open Data Parser & Clustering Test:**
   - ทดสอบ Parse ไฟล์ตัวอย่าง GeoJSON ของ USGS และ XML ของ TMD Thailand
   - ทดสอบว่าเหตุการณ์ที่เกิดในรัศมี $R_{\text{aftershock\_zone}}$ และเวลาหลัง Mainshock ถูกจัดเป็น Aftershock ไม่ใช่ Mainshock ซ้ำซ้อน

### การทดสอบด้วยตนเอง (Manual & End-to-End Verification)
1. เปิดโหมด **Live Open Data** เพื่อยืนยันว่าดึงเหตุการณ์แผ่นดินไหวล่าสุดจาก USGS/TMD ได้จริงและไม่ซ้ำซ้อน
2. เปิด **Simulation Mode** จำลองเหตุการณ์แผ่นดินไหวแม่ลาว (M6.3, ลึก 7 km) → ตรวจสอบการวาดวงรัศมี 3 สีบนแผนที่, กราฟการลดลงของอาฟเตอร์ช็อก, และสถานะแจ้งเตือนบน Virtual IoT Node / ESP32
3. ทดสอบกดส่งเหตุการณ์อาฟเตอร์ช็อกจำลองเข้าระบบ → ตรวจสอบว่า Bayesian Model ปรับเปอร์เซ็นต์ความเสี่ยงและอัปเดตหน้าจอทันที
