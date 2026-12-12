# TTRC Store — Shiprocket Admin Operations & Dispatch Guide

**Company:** Tamizh Tech (`ttrc.store`), Tamil Nadu  
**Origin Hub:** Sri Vari Garden, 22, 3rd Cross, Kurumbapalayam SSKulam, Sarcarsamakulam, Tamil Nadu – `641107`

---

## 1. How Shipping Billing Works in TTRC Store
- **Prepaid Only (No COD):** All store orders are collected online via Razorpay.
- **Combined Customer Fee:** Checkout collects `Shiprocket Live Courier Freight (by pincode & weight, min 500g) + ₹60 TTRC Handling Fee` as one single shipping charge.
- **Shiprocket Settlement:** Every order pushed to Shiprocket is marked `Prepaid`. Shiprocket deducts actual courier freight from your **Shiprocket Wallet** when an AWB is generated and picked up.

---

## 2. One-Time Shiprocket Panel Setup (Before First Dispatch)
1. **Pickup Location (`Settings → Company → Pickup Address`):**
   - Create a pickup address for **`641107`** (`Sri Vari Garden, 22, 3rd cross, Kurumbapalayam SSKulam, Sarcarsamakulam, Tamil Nadu 641107`) with exact nickname **`Primary`** (matches `SHIPROCKET_PICKUP_LOCATION` / `SHIPROCKET_PICKUP_PINCODE`).
2. **API Credentials & Environment Variables:**
   - Ensure `SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD`, `SHIPROCKET_PICKUP_PINCODE=641107`, and `SHIPPING_WEBHOOK_SECRET` are set in Vercel & `.env.local`.
3. **Real-Time Tracking Webhook (`Settings → API → Webhooks`):**
   - **URL:** `https://www.ttrc.store/api/webhooks/delivery`
   - **Auth Token Type:** `x-api-key`
   - **Token:** Exact value of `SHIPPING_WEBHOOK_SECRET`
4. **Wallet Balance:** Keep sufficient balance in your Shiprocket wallet for AWB generation.

---

## 3. Daily Admin Dispatch Workflow (Order-by-Order)

### Step 1: Payment Confirmation & Automatic Shiprocket Push
- When a customer completes Razorpay checkout (`/api/verify-payment` or `/api/webhooks/razorpay`), the order enters `/admin/orders` with **`PAID`** + **`Processing`**.
- The backend automatically calls `syncOrderToShiprocket` to create an adhoc Shiprocket order (`SR #<shiprocket_order_id>`) using default parcel size `20 × 15 × 10 cm` and `0.5 kg`.

### Step 2: Open Order in Admin & Pack Parcel
1. Open **`/admin/orders/[id]`** in TTRC Admin.
2. Verify **`PAID`** status, items, quantities, and delivery address.
3. Click **`View Tax Invoice / Bill`** (`/api/invoice/[order_number]`) to print the Bill of Supply / Invoice for packing.
4. Pack items securely (for LiPo/Li-ion batteries, keep packaging compliant for surface courier transit).
5. **Heavy / Oversized Parcels:** If the packed box weighs more than `0.5 kg` or exceeds `20 × 15 × 10 cm`, update the actual weight & box dimensions inside **`app.shiprocket.in → Orders`** *before* generating the AWB to prevent courier weight-discrepancy penalties.

### Step 3: Assign AWB & Download Shipping Label
In `/admin/orders/[id]` under **Shiprocket Automated Dispatch**:
1. Click **`Assign AWB & Generate Label`** (or **`Push to Shiprocket & Generate AWB`** if `SR #` was not auto-created yet).
2. The store assigns a courier AWB, saves `tracking_number`, `tracking_url`, `courier_name`, and generates `shipping_label_url`.
3. Click **`Download Shipping Label PDF`**, print the label, and affix it flat on the parcel.

### Step 4: Schedule Pickup & Handover (Shiprocket Dashboard)
1. Log into **`app.shiprocket.in → Orders → Ready to Ship`**.
2. Click **Schedule Pickup** for the assigned courier partner and download the **Pickup Manifest** for rider handover.

### Step 5: Tracking Sync & Customer Notifications
Once the webhook (`/api/webhooks/delivery`) receives courier scan events, TTRC order statuses update automatically:
- `READY TO SHIP` → `processing`
- `PICKED UP` / `IN TRANSIT` / `OUT FOR DELIVERY` → `shipped` *(automatically emails tracking link once)*
- `DELIVERED` → `delivered`
- `RTO DELIVERED` → `returned`
- `CANCELED` → `cancelled`

**Manual Courier Fallback:** If shipping outside Shiprocket (e.g., manual ST Courier), paste the tracking ID under **Courier Tracking / AWB Reference**, select **`Shipped (In Transit)`**, add a note, and click **`Apply Status Transition`**.

---

## 4. Troubleshooting Quick Reference
- **Order creation failed (`pickup location` error):** Ensure a pickup address with nickname **`Primary`** exists in Shiprocket Settings for `641107`.
- **AWB failed / HTTP 400:** Check Shiprocket Wallet balance or unserviceable air courier for batteries; assign courier inside `app.shiprocket.in` if manual courier selection is needed.
- **NDR (Failed Delivery):** Respond to Nondelivery Reports inside `app.shiprocket.in → NDR` within 24 hours to schedule re-attempt or approve RTO.
