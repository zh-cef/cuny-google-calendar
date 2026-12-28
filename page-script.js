console.log("page-script.js loaded successfully!");

(function () {
  const _open = XMLHttpRequest.prototype.open;
  const _send = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method, url, ...args) {
    this._requestURL = typeof url === "string" ? url : url?.toString() || "";
    return _open.call(this, method, url, ...args);
  };

  XMLHttpRequest.prototype.send = function (...args) {
    this.addEventListener("load", function () {
      const url = this.responseURL || this._requestURL || "";
      if (this.status < 200 && this.status >= 300) return;

      const isClassData = url.includes("/api/class-data");
      const isEnrollmentState = url.includes("/api/getEnrollmentState");
      if (!isClassData && !isEnrollmentState) return;

      try {
        const data = isClassData
          ? { type: "xml", raw: this.responseText }
          : { type: "json", parsed: JSON.parse(this.responseText) };

        window.postMessage(
          { type: "Fetch Data Successfully!", url, data },
          window.location.origin,
        );
      } catch (err) {
        console.log("Parsing went wrong:", url, err);
      }
    });

    return _send.apply(this, args);
  };
})();
