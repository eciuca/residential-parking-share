// ============================================================
// UseMySpot — Google Apps Script Backend (v2)
// ============================================================
// Multi-day datetime ranges, car plate management, role-based access.
//
// SETUP:
// 1. Create a Google Sheet
// 2. Extensions → Apps Script → paste this + ApiHandler.gs + index.html
// 3. Run setupSheets() once to create tabs
// 4. Deploy → New deployment → Web app
// ============================================================

// --- Sheet Names -------------------------------------------------------------
var SHEET_NAMES = {
  SPOTS: 'Spots',
  AVAILABILITY: 'Availability',
  RESERVATIONS: 'Reservations',
  USERS: 'Users',
  PLATES: 'Plates',
  LOG: 'Log'
};

// --- Utility Functions -------------------------------------------------------

function getSpreadsheet() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function getSheet(name) {
  var ss = getSpreadsheet();
  var sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  return sheet;
}

function generateId(prefix) {
  var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var id = '';
  for (var i = 0; i < 6; i++) {
    id += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return (prefix || '') + id;
}

function getSheetData(sheetName) {
  var sheet = getSheet(sheetName);
  var data = sheet.getDataRange().getValues();
  if (data.length <= 1) return [];
  var headers = data[0];
  var result = [];
  for (var i = 1; i < data.length; i++) {
    var obj = { _rowIndex: i + 1 };
    for (var j = 0; j < headers.length; j++) {
      obj[headers[j]] = data[i][j];
    }
    result.push(obj);
  }
  return result;
}

function findRow(sheetName, colHeader, value) {
  var data = getSheetData(sheetName);
  for (var i = 0; i < data.length; i++) {
    if (String(data[i][colHeader]) === String(value)) return data[i];
  }
  return null;
}

function findRows(sheetName, filterFn) {
  var data = getSheetData(sheetName);
  return data.filter(filterFn);
}

function updateCell(sheetName, rowIndex, colIndex, value) {
  getSheet(sheetName).getRange(rowIndex, colIndex).setValue(value);
}

function appendRow(sheetName, values) {
  getSheet(sheetName).appendRow(values);
}

function logAction(action, userEmail, details) {
  try {
    appendRow(SHEET_NAMES.LOG, [new Date(), action, userEmail || 'system', JSON.stringify(details || {})]);
  } catch (e) { console.error('Log error:', e); }
}

function formatDate(date) {
  if (!date) return '';
  if (typeof date === 'string') return date.substring(0, 10);
  return Utilities.formatDate(date, Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

function formatTime(date) {
  if (!date) return '';
  if (typeof date === 'string') return date;
  return Utilities.formatDate(date, Session.getScriptTimeZone(), 'HH:mm');
}

function getCurrentUserEmail() {
  return Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail();
}

function getSessionUser() {
  return getCurrentUserEmail();
}

function toDatetime(dateStr, timeStr) {
  return new Date(dateStr + 'T' + timeStr + ':00');
}


// --- Web App Entry Points ----------------------------------------------------

function doGet(e) {
  if (e && e.parameter && e.parameter.api === 'true') {
    return handleApiGet(e);
  }
  var html = HtmlService.createTemplateFromFile('index');
  return html.evaluate()
    .setTitle('UseMySpot — Parking')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);
    var result = routeAction(data);
    return ContentService.createTextOutput(JSON.stringify(result))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (error) {
    return ContentService.createTextOutput(JSON.stringify({ success: false, error: error.message }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function handleApiGet(e) {
  var endpoint = e.parameter.endpoint || '';
  var data = {};
  // Pass through query params
  for (var k in e.parameter) data[k] = e.parameter[k];
  
  switch (endpoint) {
    case 'spots': return jsonOut(handleGetSpots(data));
    case 'availability': return jsonOut(handleGetAvailability(data));
    case 'dashboard': return jsonOut(handleGetDashboard(data));
    default: return jsonOut({ success: false, error: 'Unknown endpoint' });
  }
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}


// --- API Bridge (called by frontend via google.script.run) -------------------

function handleApiRequest(data) {
  if (!data.userEmail) data.userEmail = getCurrentUserEmail();
  return routeAction(data);
}

function routeAction(data) {
  var action = data.action;
  switch (action) {
    case 'getSpots': return handleGetSpots(data);
    case 'getAvailability': return handleGetAvailability(data);
    case 'publishAvailability': return handlePublishAvailability(data);
    case 'reserveSpot': return handleReserveSpot(data);
    case 'cancelReservation': return handleCancelReservation(data);
    case 'cancelAvailability': return handleCancelAvailability(data);
    case 'getMySpots': return handleGetMySpots(data);
    case 'getMyReservations': return handleGetMyReservations(data);
    case 'getDashboard': return handleGetDashboard(data);
    case 'registerUser': return handleRegisterUser(data);
    case 'getUserProfile': return handleGetUserProfile(data);
    case 'getPlates': return handleGetPlates(data);
    case 'addPlate': return handleAddPlate(data);
    case 'removePlate': return handleRemovePlate(data);
    default: return { success: false, error: 'Unknown action: ' + action };
  }
}


// --- Handlers ----------------------------------------------------------------

/** Get all active spots */
function handleGetSpots(data) {
  try {
    var spots = getSheetData(SHEET_NAMES.SPOTS);
    var result = [];
    for (var i = 0; i < spots.length; i++) {
      var s = spots[i];
      if (s['status'] === 'inactive') continue;
      result.push({
        spotId: s['spot_id'], label: s['label'], type: s['type'],
        ownerEmail: s['owner_email'], ownerName: s['owner_name'], status: s['status']
      });
    }
    return { success: true, spots: result };
  } catch (e) { return { success: false, error: e.message }; }
}

/** Get open availability windows */
function handleGetAvailability(data) {
  try {
    var all = getSheetData(SHEET_NAMES.AVAILABILITY);
    var today = formatDate(new Date());
    var windows = [];
    
    for (var i = 0; i < all.length; i++) {
      var a = all[i];
      if (a['status'] !== 'open') continue;
      if (formatDate(a['end_date']) < today) continue;
      if (data.spotId && a['spot_id'] !== data.spotId) continue;
      
      windows.push({
        availId: a['avail_id'], spotId: a['spot_id'], spotLabel: a['spot_label'],
        startDate: formatDate(a['start_date']), startTime: formatTime(a['start_time']),
        endDate: formatDate(a['end_date']), endTime: formatTime(a['end_time']),
        status: a['status'], createdBy: a['created_by']
      });
    }
    
    windows.sort(function(a, b) {
      var da = a.startDate + a.startTime, db = b.startDate + b.startTime;
      return da < db ? -1 : da > db ? 1 : 0;
    });
    
    return { success: true, availability: windows };
  } catch (e) { return { success: false, error: e.message }; }
}

/** Publish availability — multi-day datetime range */
function handlePublishAvailability(data) {
  try {
    var userEmail = data.userEmail;
    if (!userEmail) return { success: false, error: 'User email required' };
    
    var spot = findRow(SHEET_NAMES.SPOTS, 'spot_id', data.spotId);
    if (!spot) return { success: false, error: 'Spot not found' };
    
    var user = findRow(SHEET_NAMES.USERS, 'email', userEmail);
    var isAdmin = user && user['role'] === 'admin';
    if (spot['owner_email'] !== userEmail && !isAdmin) {
      return { success: false, error: 'You do not own this spot' };
    }
    
    var newStart = toDatetime(data.startDate, data.startTime);
    var newEnd = toDatetime(data.endDate, data.endTime);
    if (newStart >= newEnd) return { success: false, error: 'End must be after start' };
    
    // Check overlaps
    var existing = findRows(SHEET_NAMES.AVAILABILITY, function(a) {
      if (String(a['spot_id']) !== String(data.spotId) || a['status'] !== 'open') return false;
      var es = toDatetime(formatDate(a['start_date']), formatTime(a['start_time']));
      var ee = toDatetime(formatDate(a['end_date']), formatTime(a['end_time']));
      return newStart < ee && es < newEnd;
    });
    if (existing.length > 0) return { success: false, error: 'Overlapping window exists' };
    
    var availId = generateId('AV-');
    // Columns: avail_id, spot_id, spot_label, start_date, start_time, end_date, end_time, status, created_by, created_at
    appendRow(SHEET_NAMES.AVAILABILITY, [
      availId, data.spotId, spot['label'],
      data.startDate, data.startTime, data.endDate, data.endTime,
      'open', userEmail, new Date()
    ]);
    
    logAction('PUBLISH', userEmail, { availId: availId, spotId: data.spotId, startDate: data.startDate, endDate: data.endDate });
    notifyAvailability(spot, data);
    
    return { success: true, availId: availId, message: 'Availability published' };
  } catch (e) { return { success: false, error: e.message }; }
}

/** Reserve a spot — full or partial range */
function handleReserveSpot(data) {
  try {
    var userEmail = data.userEmail;
    if (!userEmail) return { success: false, error: 'User email required' };
    if (!data.plate) return { success: false, error: 'Car plate required' };
    
    var avail = findRow(SHEET_NAMES.AVAILABILITY, 'avail_id', data.availId);
    if (!avail) return { success: false, error: 'Window not found' };
    if (avail['status'] !== 'open') return { success: false, error: 'No longer available (status: ' + avail['status'] + ')' };
    if (avail['created_by'] === userEmail) return { success: false, error: 'Cannot reserve your own spot' };
    
    // Determine reservation range
    var rsd = data.startDate || formatDate(avail['start_date']);
    var rst = data.startTime || formatTime(avail['start_time']);
    var red = data.endDate || formatDate(avail['end_date']);
    var ret = data.endTime || formatTime(avail['end_time']);
    
    var rStart = toDatetime(rsd, rst);
    var rEnd = toDatetime(red, ret);
    var aStart = toDatetime(formatDate(avail['start_date']), formatTime(avail['start_time']));
    var aEnd = toDatetime(formatDate(avail['end_date']), formatTime(avail['end_time']));
    
    if (rStart >= rEnd) return { success: false, error: 'Invalid time range' };
    if (rStart < aStart || rEnd > aEnd) return { success: false, error: 'Must be within available window' };
    
    // Optimistic lock
    var sheet = getSheet(SHEET_NAMES.AVAILABILITY);
    var currentStatus = sheet.getRange(avail._rowIndex, 8).getValue(); // status column
    if (currentStatus !== 'open') return { success: false, error: 'Just reserved by someone else' };
    
    // Mark original as reserved
    updateCell(SHEET_NAMES.AVAILABILITY, avail._rowIndex, 8, 'reserved');
    
    var isPartial = rStart > aStart || rEnd < aEnd;
    
    // Create leftover open windows if partial
    if (isPartial) {
      if (rStart > aStart) {
        appendRow(SHEET_NAMES.AVAILABILITY, [
          generateId('AV-'), avail['spot_id'], avail['spot_label'],
          formatDate(avail['start_date']), formatTime(avail['start_time']),
          rsd, rst, 'open', avail['created_by'], new Date()
        ]);
      }
      if (rEnd < aEnd) {
        appendRow(SHEET_NAMES.AVAILABILITY, [
          generateId('AV-'), avail['spot_id'], avail['spot_label'],
          red, ret,
          formatDate(avail['end_date']), formatTime(avail['end_time']),
          'open', avail['created_by'], new Date()
        ]);
      }
    }
    
    // User info
    var user = findRow(SHEET_NAMES.USERS, 'email', userEmail);
    var userName = user ? user['name'] : userEmail;
    var userPhone = user ? user['phone'] : '';
    
    // Create reservation
    var resId = generateId('RES-');
    // Columns: res_id, avail_id, spot_id, spot_label, start_date, start_time, end_date, end_time, reserved_by, reserver_name, reserver_phone, plate, plate_label, status, created_at
    appendRow(SHEET_NAMES.RESERVATIONS, [
      resId, data.availId, avail['spot_id'], avail['spot_label'],
      rsd, rst, red, ret,
      userEmail, userName, userPhone,
      data.plate, data.plateLabel || '',
      'confirmed', new Date()
    ]);
    
    logAction('RESERVE', userEmail, { resId: resId, availId: data.availId, plate: data.plate });
    notifyReservation(avail, userName, data.plate);
    
    return { success: true, reservationId: resId, message: 'Spot ' + avail['spot_label'] + ' reserved' };
  } catch (e) { return { success: false, error: e.message }; }
}

/** Cancel reservation */
function handleCancelReservation(data) {
  try {
    var userEmail = data.userEmail;
    var r = findRow(SHEET_NAMES.RESERVATIONS, 'res_id', data.reservationId);
    if (!r) return { success: false, error: 'Reservation not found' };
    
    var user = findRow(SHEET_NAMES.USERS, 'email', userEmail);
    var isAdmin = user && user['role'] === 'admin';
    if (r['reserved_by'] !== userEmail && !isAdmin) {
      return { success: false, error: 'Can only cancel your own reservations' };
    }
    
    updateCell(SHEET_NAMES.RESERVATIONS, r._rowIndex, 14, 'cancelled'); // status col
    
    // Re-open the availability
    var avail = findRow(SHEET_NAMES.AVAILABILITY, 'avail_id', r['avail_id']);
    if (avail && avail['status'] === 'reserved') {
      updateCell(SHEET_NAMES.AVAILABILITY, avail._rowIndex, 8, 'open');
    }
    
    logAction('CANCEL_RES', userEmail, { reservationId: data.reservationId });
    return { success: true, message: 'Reservation cancelled' };
  } catch (e) { return { success: false, error: e.message }; }
}

/** Cancel availability */
function handleCancelAvailability(data) {
  try {
    var userEmail = data.userEmail;
    var avail = findRow(SHEET_NAMES.AVAILABILITY, 'avail_id', data.availId);
    if (!avail) return { success: false, error: 'Not found' };
    
    var user = findRow(SHEET_NAMES.USERS, 'email', userEmail);
    var isAdmin = user && user['role'] === 'admin';
    if (avail['created_by'] !== userEmail && !isAdmin) {
      return { success: false, error: 'Can only cancel your own availability' };
    }
    
    if (avail['status'] === 'reserved') {
      var r = findRow(SHEET_NAMES.RESERVATIONS, 'avail_id', data.availId);
      if (r && r['status'] === 'confirmed') {
        updateCell(SHEET_NAMES.RESERVATIONS, r._rowIndex, 14, 'cancelled');
      }
    }
    
    updateCell(SHEET_NAMES.AVAILABILITY, avail._rowIndex, 8, 'cancelled');
    logAction('CANCEL_AVAIL', userEmail, { availId: data.availId });
    return { success: true, message: 'Availability cancelled' };
  } catch (e) { return { success: false, error: e.message }; }
}

/** Get spots owned by user */
function handleGetMySpots(data) {
  try {
    var userEmail = data.userEmail;
    if (!userEmail) return { success: false, error: 'Email required' };
    
    var spots = findRows(SHEET_NAMES.SPOTS, function(s) { return s['owner_email'] === userEmail; });
    var allAvail = getSheetData(SHEET_NAMES.AVAILABILITY);
    var today = formatDate(new Date());
    
    var result = spots.map(function(s) {
      var windows = allAvail.filter(function(a) {
        return a['spot_id'] === s['spot_id'] && formatDate(a['end_date']) >= today &&
               (a['status'] === 'open' || a['status'] === 'reserved');
      }).map(function(a) {
        return {
          availId: a['avail_id'],
          startDate: formatDate(a['start_date']), startTime: formatTime(a['start_time']),
          endDate: formatDate(a['end_date']), endTime: formatTime(a['end_time']),
          status: a['status']
        };
      });
      return { spotId: s['spot_id'], label: s['label'], type: s['type'], status: s['status'], availability: windows };
    });
    
    return { success: true, spots: result };
  } catch (e) { return { success: false, error: e.message }; }
}

/** Get user's reservations */
function handleGetMyReservations(data) {
  try {
    var userEmail = data.userEmail;
    if (!userEmail) return { success: false, error: 'Email required' };
    
    var reservations = findRows(SHEET_NAMES.RESERVATIONS, function(r) {
      return r['reserved_by'] === userEmail && r['status'] === 'confirmed';
    });
    
    var result = reservations.map(function(r) {
      return {
        reservationId: r['res_id'], spotLabel: r['spot_label'],
        startDate: formatDate(r['start_date']), startTime: formatTime(r['start_time']),
        endDate: formatDate(r['end_date']), endTime: formatTime(r['end_time']),
        plate: r['plate'], plateLabel: r['plate_label'], status: r['status']
      };
    });
    
    result.sort(function(a, b) {
      var da = a.startDate + a.startTime, db = b.startDate + b.startTime;
      return da < db ? -1 : da > db ? 1 : 0;
    });
    
    return { success: true, reservations: result };
  } catch (e) { return { success: false, error: e.message }; }
}

/** Dashboard summary */
function handleGetDashboard(data) {
  try {
    var spots = getSheetData(SHEET_NAMES.SPOTS).filter(function(s) { return s['status'] !== 'inactive'; });
    var avail = getSheetData(SHEET_NAMES.AVAILABILITY);
    var now = new Date();
    var today = formatDate(now);
    
    var currentlyOpen = avail.filter(function(a) {
      if (a['status'] !== 'open') return false;
      var s = toDatetime(formatDate(a['start_date']), formatTime(a['start_time']));
      var e = toDatetime(formatDate(a['end_date']), formatTime(a['end_time']));
      return now >= s && now <= e;
    });
    
    var upcoming = avail.filter(function(a) {
      if (a['status'] !== 'open') return false;
      var s = toDatetime(formatDate(a['start_date']), formatTime(a['start_time']));
      return s > now && formatDate(a['end_date']) >= today;
    });
    
    return {
      success: true,
      dashboard: {
        totalSpots: spots.length,
        currentlyAvailable: currentlyOpen.length,
        upcoming: upcoming.length,
        currentList: currentlyOpen.map(function(a) {
          return { spotLabel: a['spot_label'], endDate: formatDate(a['end_date']), endTime: formatTime(a['end_time']) };
        })
      }
    };
  } catch (e) { return { success: false, error: e.message }; }
}

/** Register / update user */
function handleRegisterUser(data) {
  try {
    if (!data.email) return { success: false, error: 'Email required' };
    var existing = findRow(SHEET_NAMES.USERS, 'email', data.email);
    if (existing) {
      if (data.name) updateCell(SHEET_NAMES.USERS, existing._rowIndex, 2, data.name);
      if (data.phone) updateCell(SHEET_NAMES.USERS, existing._rowIndex, 3, data.phone);
      return { success: true, message: 'Updated', isNew: false };
    }
    appendRow(SHEET_NAMES.USERS, [data.email, data.name || '', data.phone || '', data.role || 'user', 'yes', data.phone ? 'yes' : 'no', new Date()]);
    logAction('REGISTER', data.email, { name: data.name });
    return { success: true, message: 'Registered', isNew: true };
  } catch (e) { return { success: false, error: e.message }; }
}

/** Get user profile */
function handleGetUserProfile(data) {
  try {
    var email = data.userEmail || data.email;
    if (!email) return { success: false, error: 'Email required' };
    var user = findRow(SHEET_NAMES.USERS, 'email', email);
    if (!user) return { success: false, user: null };
    return { success: true, user: { email: user['email'], name: user['name'], phone: user['phone'], role: user['role'] } };
  } catch (e) { return { success: false, error: e.message }; }
}

/** Get plates for a user */
function handleGetPlates(data) {
  try {
    var userEmail = data.userEmail;
    if (!userEmail) return { success: false, error: 'Email required' };
    var plates = findRows(SHEET_NAMES.PLATES, function(p) { return p['owner_email'] === userEmail; });
    return {
      success: true,
      plates: plates.map(function(p) { return { plate: p['plate'], label: p['label'] }; })
    };
  } catch (e) { return { success: false, error: e.message }; }
}

/** Add a plate */
function handleAddPlate(data) {
  try {
    var userEmail = data.userEmail;
    if (!userEmail) return { success: false, error: 'Email required' };
    if (!data.plate || !data.plate.trim()) return { success: false, error: 'Plate required' };
    var existing = findRows(SHEET_NAMES.PLATES, function(p) {
      return p['owner_email'] === userEmail && p['plate'] === data.plate.trim();
    });
    if (existing.length > 0) return { success: false, error: 'Plate already exists' };
    appendRow(SHEET_NAMES.PLATES, [data.plate.trim(), data.label || '', userEmail, new Date()]);
    logAction('ADD_PLATE', userEmail, { plate: data.plate });
    return { success: true, message: 'Plate added' };
  } catch (e) { return { success: false, error: e.message }; }
}

/** Remove a plate */
function handleRemovePlate(data) {
  try {
    var userEmail = data.userEmail;
    var plate = findRows(SHEET_NAMES.PLATES, function(p) {
      return p['owner_email'] === userEmail && p['plate'] === data.plate;
    });
    if (plate.length === 0) return { success: false, error: 'Plate not found' };
    var sheet = getSheet(SHEET_NAMES.PLATES);
    sheet.deleteRow(plate[0]._rowIndex);
    logAction('REMOVE_PLATE', userEmail, { plate: data.plate });
    return { success: true, message: 'Plate removed' };
  } catch (e) { return { success: false, error: e.message }; }
}


// --- Notifications -----------------------------------------------------------

function notifyAvailability(spot, data) {
  try {
    var users = findRows(SHEET_NAMES.USERS, function(u) { return u['notify_email'] === 'yes'; });
    var subject = '🅿️ Spot available: ' + spot['label'];
    var body = 'Parking spot ' + spot['label'] + ' (' + spot['type'] + ') is now available.\n\n' +
      'From: ' + data.startDate + ' ' + data.startTime + '\n' +
      'Until: ' + data.endDate + ' ' + data.endTime + '\n' +
      'Shared by: ' + spot['owner_name'] + '\n\nReserve it in UseMySpot!';
    for (var i = 0; i < users.length; i++) {
      if (users[i]['email'] !== spot['owner_email']) {
        try { MailApp.sendEmail(users[i]['email'], subject, body); } catch (e) { }
      }
    }
  } catch (e) { console.error('Notify error:', e); }
}

function notifyReservation(avail, reserverName, plate) {
  try {
    var subject = '🅿️ Your spot ' + avail['spot_label'] + ' was reserved';
    var body = 'Your parking spot was reserved.\n\n' +
      'Spot: ' + avail['spot_label'] + '\n' +
      'Reserved by: ' + reserverName + '\n' +
      'Plate: ' + plate + '\n';
    MailApp.sendEmail(avail['created_by'], subject, body);
  } catch (e) { console.error('Notify error:', e); }
}


// --- Scheduled: Expire past windows ------------------------------------------

function expirePastWindows() {
  var now = new Date();
  var avail = getSheetData(SHEET_NAMES.AVAILABILITY);
  var count = 0;
  for (var i = 0; i < avail.length; i++) {
    var a = avail[i];
    if (a['status'] === 'open' || a['status'] === 'reserved') {
      var end = toDatetime(formatDate(a['end_date']), formatTime(a['end_time']));
      if (now > end) {
        updateCell(SHEET_NAMES.AVAILABILITY, a._rowIndex, 8, 'expired');
        count++;
      }
    }
  }
  var res = getSheetData(SHEET_NAMES.RESERVATIONS);
  for (var j = 0; j < res.length; j++) {
    var r = res[j];
    if (r['status'] === 'confirmed') {
      var rend = toDatetime(formatDate(r['end_date']), formatTime(r['end_time']));
      if (now > rend) updateCell(SHEET_NAMES.RESERVATIONS, r._rowIndex, 14, 'expired');
    }
  }
  logAction('EXPIRE', 'system', { count: count });
}


// --- Form Submission Handler -------------------------------------------------

function onFormSubmit(e) {
  try {
    var r = e.namedValues;
    var email = (r['Email Address'] || r['Email'] || [''])[0];
    var name = (r['Name'] || [''])[0];
    var phone = (r['Phone'] || r['Phone Number'] || [''])[0];
    var spotLabels = (r['Parking Spot Label(s)'] || [''])[0];
    var spotType = (r['Spot Type'] || ['indoor'])[0];
    if (!email) return;
    
    handleRegisterUser({ email: email, name: name, phone: phone, role: 'owner' });
    
    if (spotLabels) {
      var labels = spotLabels.split(',');
      for (var i = 0; i < labels.length; i++) {
        var label = labels[i].trim();
        if (!label) continue;
        var exists = findRow(SHEET_NAMES.SPOTS, 'label', label);
        if (!exists) {
          var spotId = generateId('SP-');
          appendRow(SHEET_NAMES.SPOTS, [spotId, label, spotType, email, name, phone, 'active', new Date()]);
          logAction('REGISTER_SPOT_FORM', email, { spotId: spotId, label: label });
        }
      }
    }
  } catch (e) { console.error('Form error:', e); }
}


// --- Sheet Setup (run once) --------------------------------------------------

function setupSheets() {
  var configs = [
    { name: SHEET_NAMES.SPOTS,
      headers: ['spot_id','label','type','owner_email','owner_name','owner_phone','status','created_at'],
      color: '#4285f4' },
    { name: SHEET_NAMES.AVAILABILITY,
      headers: ['avail_id','spot_id','spot_label','start_date','start_time','end_date','end_time','status','created_by','created_at'],
      color: '#34a853' },
    { name: SHEET_NAMES.RESERVATIONS,
      headers: ['res_id','avail_id','spot_id','spot_label','start_date','start_time','end_date','end_time','reserved_by','reserver_name','reserver_phone','plate','plate_label','status','created_at'],
      color: '#ea4335' },
    { name: SHEET_NAMES.USERS,
      headers: ['email','name','phone','role','notify_email','notify_whatsapp','registered_at'],
      color: '#fbbc04' },
    { name: SHEET_NAMES.PLATES,
      headers: ['plate','label','owner_email','created_at'],
      color: '#9c27b0' },
    { name: SHEET_NAMES.LOG,
      headers: ['timestamp','action','user','details'],
      color: '#9e9e9e' }
  ];
  
  for (var i = 0; i < configs.length; i++) {
    var c = configs[i];
    var sheet = getSheet(c.name);
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(c.headers);
      sheet.getRange(1, 1, 1, c.headers.length)
        .setFontWeight('bold').setBackground(c.color).setFontColor(c.color === '#fbbc04' ? 'black' : 'white');
      sheet.setFrozenRows(1);
    }
  }
  
  SpreadsheetApp.getUi().alert('UseMySpot sheets initialized! (6 tabs created)');
}