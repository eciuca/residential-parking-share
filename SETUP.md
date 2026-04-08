# UseMySpot — Setup Guide (v2)

## What You Get

3 files to paste into Google Apps Script:

| File | What it does |
|------|-------------|
| **Code.gs** | All backend logic + sheet setup + API for WhatsApp |
| **index.html** | Web app UI (3 tabs: Available, My Spots, Reservations) |

That's it — no ApiHandler.gs needed anymore, it's merged into Code.gs.

---

## Step-by-Step Deployment

### 1. Create the Google Sheet
- Go to [sheets.google.com](https://sheets.google.com) → New spreadsheet
- Name it **"UseMySpot"**

### 2. Open Apps Script
- In the sheet: **Extensions → Apps Script**

### 3. Add the code
- **Replace** the default `Code.gs` with the `Code.gs` file
- **File → New → HTML** → name it exactly `index` → paste `index.html`

Your project should show:
```
📄 Code.gs
📄 index.html
```

### 4. Initialize the sheets
- In the function dropdown (top toolbar), select **`setupSheets`**
- Click **▶ Run**
- Authorize when prompted (first time only)
- You'll see: "UseMySpot sheets initialized! (6 tabs created)"

This creates 6 tabs:
- **Spots** (blue) — parking space registry
- **Availability** (green) — shared time windows
- **Reservations** (red) — bookings
- **Users** (yellow) — registered residents
- **Plates** (purple) — car plate numbers
- **Log** (gray) — audit trail

### 5. Add your building's spots
In the **Spots** tab, add rows:

| spot_id | label | type | owner_email | owner_name | owner_phone | status | created_at |
|---------|-------|------|-------------|------------|-------------|--------|------------|
| SP-001 | A-01 | indoor | alice@domain.com | Alice | +40712345678 | active | 2026-04-08 |
| SP-002 | B-03 | indoor | bob@domain.com | Bob | +40798765432 | active | 2026-04-08 |
| SP-003 | OUT-01 | outdoor | alice@domain.com | Alice | +40712345678 | active | 2026-04-08 |

In the **Users** tab:

| email | name | phone | role | notify_email | notify_whatsapp | registered_at |
|-------|------|-------|------|-------------|-----------------|---------------|
| alice@domain.com | Alice | +40712345678 | owner | yes | yes | 2026-04-08 |
| bob@domain.com | Bob | +40798765432 | owner | yes | yes | 2026-04-08 |
| admin@domain.com | Admin | | admin | yes | no | 2026-04-08 |

### 6. Deploy as Web App
1. **Deploy → New deployment**
2. Gear icon ⚙️ → **Web app**
3. Settings:
   - Description: `UseMySpot v2`
   - Execute as: **Me**
   - Who has access: **Anyone with a Google account** (or your Workspace domain)
4. Click **Deploy** → copy the URL

### 7. Set up auto-expiration
- **Triggers → Add Trigger**
- Function: `expirePastWindows`
- Event source: Time-driven
- Type: Day timer → midnight

### 8. (Optional) Set up Google Form
For resident self-registration:
1. Create a Form: Name, Email, Phone, Parking Spot Label(s), Spot Type
2. Link responses to your UseMySpot spreadsheet
3. In Apps Script: Triggers → Add Trigger → `onFormSubmit` → From spreadsheet → On form submit

---

## Data Model (v2)

### Availability uses full datetime ranges:
- `start_date` + `start_time` → `end_date` + `end_time`
- Can span multiple days (e.g. Friday 18:00 → Monday 08:00)

### Partial reservations:
- When someone reserves part of a window, the system splits the remainder into new open windows
- Example: Window is Mon–Fri. User reserves Tue–Wed. Two new open windows are created: Mon–Tue and Wed–Fri.

### Car plates:
- Users register plates in the Plates tab
- Each reservation records which plate will use the spot

---

## WhatsApp Agent API

Your agent calls the web app URL via HTTP.

### GET — Query data
```
GET {URL}?api=true&endpoint=availability
GET {URL}?api=true&endpoint=dashboard
GET {URL}?api=true&endpoint=spots
```

### POST — Actions
```bash
curl -X POST {URL} \
  -H "Content-Type: application/json" \
  -d '{
    "action": "reserveSpot",
    "userEmail": "resident@domain.com",
    "availId": "AV-ABC123",
    "plate": "12-345-67",
    "startDate": "2026-04-10",
    "startTime": "09:00",
    "endDate": "2026-04-10",
    "endTime": "17:00"
  }'
```

### All POST actions:
| Action | Required fields |
|--------|----------------|
| `getAvailability` | `spotId?` |
| `publishAvailability` | `userEmail`, `spotId`, `startDate`, `startTime`, `endDate`, `endTime` |
| `reserveSpot` | `userEmail`, `availId`, `plate`, `startDate?`, `startTime?`, `endDate?`, `endTime?` |
| `cancelReservation` | `userEmail`, `reservationId` |
| `cancelAvailability` | `userEmail`, `availId` |
| `getMySpots` | `userEmail` |
| `getMyReservations` | `userEmail` |
| `getPlates` | `userEmail` |
| `addPlate` | `userEmail`, `plate`, `label?` |
| `removePlate` | `userEmail`, `plate` |
| `registerUser` | `email`, `name?`, `phone?`, `role?` |

---

## Important Notes

- **Every code change** requires: Deploy → Manage deployments → Edit → New version → Deploy
- The web app runs as **your** Google account — residents never directly edit the sheet
- `Session.getActiveUser().getEmail()` identifies the logged-in user
- For WhatsApp API calls, add an API secret check in `doPost` for security
- Email quota: 100/day (free Gmail) or 1,500/day (Workspace)
