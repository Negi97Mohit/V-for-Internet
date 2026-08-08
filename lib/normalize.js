// Normalizes a URL so votes/comments on "the same page" collapse to one key,
// regardless of tracking params, trailing slashes, or hash fragments.
function normalizeUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    u.hostname = u.hostname.toLowerCase();
    u.hash = "";

    const trackingParams = [
      "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
      "fbclid", "gclid", "gclsrc", "igshid", "ref", "mc_cid", "mc_eid"
    ];
    trackingParams.forEach((p) => u.searchParams.delete(p));
    u.searchParams.sort();

    let pathname = u.pathname;
    if (pathname.length > 1 && pathname.endsWith("/")) {
      pathname = pathname.slice(0, -1);
    }
    u.pathname = pathname;

    let result = `${u.protocol}//${u.hostname}${u.pathname}`;
    const qs = u.searchParams.toString();
    if (qs) result += `?${qs}`;
    return result;
  } catch (e) {
    return rawUrl;
  }
}

if (typeof module !== "undefined") {
  module.exports = { normalizeUrl };
}
