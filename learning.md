# Learning Guide: Predictive Stockout & Expiry Intelligence (Q2)

This note explains how **MedPulse AI** predicts medicine stockouts and expiry waste without external LLM APIs, and why this statistical + simulation approach outperforms simple averages.

---

## 1. Why a Simple Moving Average Fails in Healthcare Supply Chains

Suppose **Facility A** consumed Medicine X over the last 10 days as follows:
`[1, 1, 1, 1, 1, 1, 2, 1, 2, 2]` (mean = `1.3 units/day`, rising toward `~1.7–2.0/day`).

A naive 10-day moving average treats day 1 and day 10 identically (`1.3/day`). If consumption is accelerating (e.g., an early seasonal flu wave or new clinic intake), a flat average underestimates tomorrow's demand and predicts a stockout **too late**.

Worse, dividing `On-Hand Stock / avgDailyDemand` breaks completely when batches expire mid-horizon:
- Suppose **Facility B** has **100 units** of Medicine X and consumes **2 units/day**.
- Naive math says: `100 / 2 = 50 days of supply` (looks completely safe!).
- **Reality**: If `60 units` belong to a batch expiring in **18 days** and `40 units` expire in **90 days**, Facility B can only consume `18 × 2 = 36 units` from the expiring batch before day 18. The remaining **24 units expire on day 18**, leaving only the `40-unit` batch (`20 days` more)! So actual usable coverage is **38 days**, not 50—and **24 units are silently lost**.

---

## 2. Our Two-Part Forecasting Engine

### Part A: Holt's Double Exponential Smoothing (Level + Trend)
Instead of a flat average, we maintain two coupled states over the daily history $y_1, y_2, \dots, y_t$:

1. **Level ($L_t$)** — smoothed current daily consumption rate:
   $$L_t = \alpha y_t + (1 - \alpha)(L_{t-1} + T_{t-1})$$
2. **Trend ($T_t$)** — smoothed daily slope (is demand rising or falling?):
   $$T_t = \beta (L_t - L_{t-1}) + (1 - \beta) T_{t-1}$$

With default smoothing weights $\alpha = 0.35$ and $\beta = 0.15$:
- Recent days weigh more than older days.
- Sudden single-day noise doesn't panic the model (damped by $\beta = 0.15$), while sustained surges create a positive $T_t$.
- Forecast for $h$ days ahead (damped slightly by $\phi = 0.92$ so trends don't explode linearly to infinity over 30 days):
  $$\hat{y}_{t+h} = \max\left(0.1,\; L_t + T_t \sum_{i=1}^{h} \phi^i\right)$$

### Part B: Uncertainty Bounds (Safety Buffer)
We measure historical one-step forecast residuals $e_t = y_t - \hat{y}_t$ to get residual standard deviation $\sigma$.
For a $h$-day horizon (such as supplier lead time $L$):
- **90% Upper Demand Bound** = $\sum_{h=1}^{L} \hat{y}_{t+h} + 1.645 \cdot \sigma \cdot \sqrt{L}$
- This drives the **Dynamic Reorder Point (ROP)**:
  $$\text{ROP} = \text{Expected Lead-Time Demand} + 1.645 \cdot \sigma \cdot \sqrt{L}$$
  Volatile medicines automatically get a larger safety buffer than steady-demand medicines.

### Part C: Day-by-Day FEFO Depletion Simulation
Once we have the daily forecast curve $\hat{y}_{t+1}, \hat{y}_{t+2}, \dots, \hat{y}_{t+60}$, we step forward day-by-day against the facility's actual **Batches** sorted by earliest `expiryDay` (**FEFO**):
1. Remove any batch units whose `expiryDay <= currentSimDay + h` (logging them as **At-Risk Stock / Projected Waste**).
2. Subtract day $h$'s forecasted demand $\hat{y}_{t+h}$ from the earliest-expiring remaining batch(es).
3. The first day $h$ where remaining stock hits `0` is the exact **Predicted Stockout Day** (`daysOfSupply`).

---

## 3. Summary of Benefits

| Capability | Naive `Stock / Mean` | MedPulse AI (Damped Holt + FEFO Sim) |
|---|---|---|
| Catches rising outbreaks early | No | Yes (via trend $T_t$) |
| Prevents infinite linear explosion | N/A | Yes (damping $\phi = 0.92$) |
| Detects mid-horizon batch expiry | No | Yes (exact FEFO day-by-day sim) |
| Quantifies uncertainty for ROP | Fixed % guess | Statistically scaled by $\sigma\sqrt{L}$ |
| Requires external API keys | No | No (100% deterministic TypeScript) |
