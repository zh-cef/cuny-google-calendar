console.log("content-script.js loaded successfully!");

let classData = null;
let enrollmentState = null;

const DAY_NAMES = {
  1: "SU",
  2: "MO",
  3: "TU",
  4: "WE",
  5: "TH",
  6: "FR",
  7: "SA",
};

const minToTimeStr = (t) => {
  const hh = String(Math.floor(t / 60)).padStart(2, "0");
  const mm = String(t % 60).padStart(2, "0");
  return `${hh}:${mm}`;
};

const dayToDate = (d) => {
  const base = Date.UTC(2008, 0, 1);
  const target = new Date(base + (d - 1) * 86_400_000);
  return target.toISOString().slice(0, 10);
};

const getEnrolledMap = () => {
  const cnfs = enrollmentState.parsed?.cnfs;
  const enrolledByKey = new Map();

  cnfs.forEach((item) => {
    enrolledByKey.set(item.cnKey, item.enr);
  });

  return enrolledByKey;
};

const parseCourse = (courseElement, enr) => {
  const cnKey = courseElement.getAttribute("key");
  const title = courseElement.querySelector("offering").getAttribute("title");
  const selectionElement = [
    ...courseElement.querySelectorAll("selection"),
  ].find((s) => s.getAttribute("key") === enr);
  const uselectionElement = selectionElement.parentElement;
  const tbById = new Map();
  for (const child of uselectionElement.children) {
    if (child.tagName.toLowerCase() === "timeblock")
      tbById.set(child.getAttribute("id"), child);
  }
  const blocks = [];

  [...selectionElement.querySelectorAll("block")].forEach((blockElement) => {
    const teacher = blockElement.getAttribute("teacher");
    const location = blockElement.getAttribute("location");
    blockElement
      .getAttribute("timeblockids")
      .split(",")
      .forEach((rawId) => {
        const id = rawId.trim();
        const tbElement = tbById.get(id);

        const day = Number.parseInt(tbElement.getAttribute("day"));
        const t1 = Number.parseInt(tbElement.getAttribute("t1"));
        const t2 = Number.parseInt(tbElement.getAttribute("t2"));
        const d1 = Number.parseInt(tbElement.getAttribute("d1"));
        const d2 = Number.parseInt(tbElement.getAttribute("d2"));

        blocks.push({
          timeblockID: id,
          day,
          dayName: DAY_NAMES[day],
          startTime: minToTimeStr(t1),
          endTime: minToTimeStr(t2),
          startDate: dayToDate(d1),
          endDate: dayToDate(d2),
          teacher,
          location,
        });
      });
  });

  return {
    cnKey,
    enr,
    title,
    blocks,
  };
};

const xmlParse = (xmlString, enrolledByKey) => {
  const parser = new DOMParser();
  const xml = parser.parseFromString(xmlString, "text/xml");

  const parserError = xml.querySelector("parsererror");
  if (parserError) {
    throw new Error("XML parsererror: " + parserError.textContent.trim());
  }

  const term = xml.querySelector("classdata > term").getAttribute("v");
  const matchedCourses = [...xml.querySelectorAll("classdata > course")].map(
    (courseElement) => {
      const cnKey = courseElement.getAttribute("key");
      const enr = enrolledByKey.get(cnKey);
      return parseCourse(courseElement, enr);
    },
  );

  return {
    term,
    matchedCourses,
  };
};

const syncEnrolledSchedule = () => {
  if (!classData || !enrollmentState) return;

  const xmlRaw = classData?.raw;
  if (!xmlRaw) return;

  try {
    const enrolledByKey = getEnrolledMap();
    const parsedSchedule = xmlParse(xmlRaw, enrolledByKey);

    chrome.storage.local.set({ parsedSchedule });
  } catch (err) {
    console.error("Could not parse schedule:", err);
    chrome.storage.local.remove("parsedSchedule");
  }
};

window.addEventListener("message", (event) => {
  if (event.source !== window) return;
  if (event.data?.type !== "Fetch Data Successfully!") return;

  const { url, data } = event.data;
  if (url.includes("/api/class-data")) {
    try {
      classData = data;
      console.log("Fetched class data");
      syncEnrolledSchedule();
    } catch (err) {
      console.error("Error handling classData:", err);
    }
  } else if (url.includes("/api/getEnrollmentState")) {
    enrollmentState = data;
    console.log("Fetched enrollment state");
    syncEnrolledSchedule();
  }
});
