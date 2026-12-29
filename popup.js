console.log("popup.js loaded successfully!");

const TIME_ZONE = "America/New_York";

const getAccessToken = async (interactive = true) => {
  const { token } = await chrome.identity.getAuthToken({ interactive });
  return token;
};

const formatLocalDate = (date) => {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
};

const toGoogleCalendarEvent = (course, block) => {
  const byDay = block.dayName;

  const start = new Date(`${block.startDate}T00:00:00`);
  const target = block.day - 1;
  const diff = (target - start.getDay() + 7) % 7;
  start.setDate(start.getDate() + diff);
  const firstDateStr = formatLocalDate(start);
  const end = new Date(`${block.endDate}T23:59:59`)
    .toISOString()
    .replace(/[-:]|\.\d{3}/g, "");

  return {
    summary: course.title,
    location: block.location || "",
    description: `Instructor: ${block.teacher || "TBA"}\nCourse Key: ${course.cnKey}`,
    start: {
      dateTime: `${firstDateStr}T${block.startTime}:00`,
      timeZone: TIME_ZONE,
    },
    end: {
      dateTime: `${firstDateStr}T${block.endTime}:00`,
      timeZone: TIME_ZONE,
    },
    recurrence: [`RRULE:FREQ=WEEKLY;BYDAY=${byDay};UNTIL=${end}`],
  };
};

const getOrCreateTermCalendar = async (token, term) => {
  const base = "https://www.googleapis.com/calendar/v3/calendars";
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };

  const { calendarIds = {} } = await chrome.storage.local.get("calendarIds");
  const savedId = calendarIds[term];

  if (savedId) {
    const res = await fetch(`${base}/${encodeURIComponent(savedId)}`, {
      headers,
    });

    if (res.ok) return savedId;
    if (res.status !== 404 && res.status !== 410) {
      if (res.status === 401) {
        await chrome.identity.removeCachedAuthToken({ token });
      }
      throw new Error(`Could not open the calendar (${res.status})`);
    }
  }

  const createRes = await fetch(base, {
    method: "POST",
    headers,
    body: JSON.stringify({
      summary: `CUNY - ${term}`,
      timeZone: TIME_ZONE,
    }),
  });

  if (!createRes.ok) {
    if (createRes.status === 401) {
      await chrome.identity.removeCachedAuthToken({ token });
    }
    const errText = await createRes.text();
    throw new Error(
      `Failed to create calendar (${createRes.status}): ${errText}`,
    );
  }

  const { id } = await createRes.json();
  await chrome.storage.local.set({
    calendarIds: { ...calendarIds, [term]: id },
  });
  return id;
};

const makeEventId = async (term, course, block) => {
  const key = [
    term,
    course.cnKey,
    course.enr,
    block.day,
    block.startTime,
    block.startDate,
  ].join("|");

  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(key),
  );

  return [...new Uint8Array(hash)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
};

const insertEvent = async (token, event, calendarId) => {
  const eventsUrl = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`;
  const send = (method, url) =>
    fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(event),
    });

  let res = await send("POST", eventsUrl);

  if (res.status === 409) {
    res = await send("PUT", `${eventsUrl}/${event.id}`);
  }

  if (res.status === 401) {
    await chrome.identity.removeCachedAuthToken({ token });
    throw new Error("Token expired or invalid. Please try syncing again.");
  }

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Calendar API error (${res.status}): ${errText}`);
  }
};

document.addEventListener("DOMContentLoaded", () => {
  const goScheduleBuilderButton = document.querySelector("#goScheduleBuilder");
  const syncButton = document.querySelector("#syncData");
  const status = document.querySelector("#status");
  const SCHEDULE_BUILDER_URL = "https://sb.cunyfirst.cuny.edu/";

  chrome.storage.local.get("parsedSchedule").then(({ parsedSchedule }) => {
    status.textContent = parsedSchedule?.matchedCourses.length
      ? `Ready: ${parsedSchedule.term}, ${parsedSchedule.matchedCourses.length} courses`
      : "Open Schedule Builder and load your schedule first.";
  });

  goScheduleBuilderButton.addEventListener("click", () => {
    chrome.tabs.create({ url: SCHEDULE_BUILDER_URL });
  });

  syncButton.addEventListener("click", async () => {
    syncButton.disabled = true;
    const originalText = syncButton.textContent;
    syncButton.textContent = "Exporting...";
    try {
      const { parsedSchedule } =
        await chrome.storage.local.get("parsedSchedule");
      if (!parsedSchedule?.matchedCourses.some((c) => c.blocks.length)) {
        status.textContent =
          "No class meetings found. Load your schedule in Schedule Builder first.";
        return;
      }
      status.textContent = `Exporting ${parsedSchedule.term}...`;
      const token = await getAccessToken();
      const term = parsedSchedule.term;
      const calendarId = await getOrCreateTermCalendar(token, term);

      let count = 0;
      for (const course of parsedSchedule.matchedCourses) {
        for (const block of course.blocks) {
          const event = toGoogleCalendarEvent(course, block);
          event.id = await makeEventId(term, course, block);
          event.status = "confirmed";
          await insertEvent(token, event, calendarId);
          count++;
        }
      }
      status.textContent = `Done: ${count} weekly events in "CUNY - ${term}".`;
    } catch (err) {
      console.error("Export failed:", err);
      status.textContent = `Export failed: ${err.message}`;
    } finally {
      syncButton.disabled = false;
      syncButton.textContent = originalText;
    }
  });
});
