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
  const end = block.endDate.replaceAll("-", "") + "T235959Z";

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

const getOrCreateTermCalendar = async (token, termName) => {
  const summary = `CUNY - ${termName}`;

  const listRes = await fetch(
    "https://www.googleapis.com/calendar/v3/users/me/calendarList",
    {
      headers: { Authorization: `Bearer ${token}` },
    },
  );

  if (!listRes.ok) {
    const errText = await listRes.text();
    throw new Error(`Failed to list calendars (${listRes.status}): ${errText}`);
  }

  const listData = await listRes.json();
  const existing = listData.items?.find((cal) => cal.summary === summary);
  if (existing) return existing.id;

  const createRes = await fetch(
    "https://www.googleapis.com/calendar/v3/calendars",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        summary,
        timeZone: TIME_ZONE,
      }),
    },
  );

  if (!createRes.ok) {
    const errText = await createRes.text();
    throw new Error(
      `Failed to create calendar (${createRes.status}): ${errText}`,
    );
  }

  const created = await createRes.json();
  return created.id;
};

const insertEvent = async (token, event, calendarID) => {
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarID)}/events`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(event),
    },
  );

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
  const SCHEDULE_BUILDER_URL = "https://sb.cunyfirst.cuny.edu/";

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
      const token = await getAccessToken();
      const termName = parsedSchedule.term;
      const calendarID = await getOrCreateTermCalendar(token, termName);

      for (const course of parsedSchedule.matchedCourses) {
        for (const block of course.blocks) {
          const event = toGoogleCalendarEvent(course, block);
          await insertEvent(token, event, calendarID);
        }
      }
    } catch (err) {
      console.error("Export failed:", err);
    } finally {
      syncButton.disabled = false;
      syncButton.textContent = originalText;
    }
  });
});
