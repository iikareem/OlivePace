import { FIXTURE_NOW } from "./fixture";

// The design images show one moment on a Mac set to 24-hour time.
Date.now = () => FIXTURE_NOW;
const options = Intl.DateTimeFormat.prototype.resolvedOptions;
const twelve = new URLSearchParams(location.hash.slice(1)).has("twelve");
Intl.DateTimeFormat.prototype.resolvedOptions = function () {
  return { ...options.call(this), hour12: twelve };
};
