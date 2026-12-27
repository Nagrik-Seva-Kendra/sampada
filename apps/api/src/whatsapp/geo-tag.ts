import { detectDistrict } from "./guideline/districts.js";

/**
 * The property's geo tag for SAMPADA 2.0, done by the office for a fee (the owner, 27-12-2026): Rs 251 a property, for
 * now only in Gwalior town; the rest of the district comes later (REST_OF_DISTRICT, NEAR_KM). Pure: the words and the
 * place; the talk itself -- where, then when -- is kept in front-door.service.ts.
 */
export interface GeoTagConfig {
  contact: string;
  fee: number;
  appUrl: string | null;
}
const FEE = 251;
export function geoTagConfig(): GeoTagConfig {
  const contact = (process.env.GEOTAG_CONTACT ?? "7222901063").replace(/\D/g, "").slice(-10) || "7222901063";
  const fee = Number(process.env.GEOTAG_FEE ?? FEE);
  const appUrl = process.env.GEOTAG_APP_URL?.trim();
  return { contact, fee: Number.isFinite(fee) && fee >= 0 ? fee : FEE, appUrl: appUrl && /^https:\/\//.test(appUrl) ? appUrl : null };
}

/** "geo tag", "jio tag", "जियो टैग". */
export const GEO = /जियो|जिओ|जीओ|(?<![a-z])(?:geo|jio|jiyo)\s*-?\s*tag|geotag/i;
const ASKS = /\?|कैसे|kaise|kese|कितन|kitn|क्या|(?<![a-z])k[iy]+a+(?![a-z])|क्यों|kyu|kyo|कब|(?<![a-z])kab(?![a-z])|कौन|kaun|ज़रूरी|जरूरी|zaroori|zaruri|jaruri|(?<![a-z])(?:how|what|why|when|who|is|need(?:ed)? for)(?![a-z])/i;
const DO_IT =
  /करवा|करा\s*(?:ना|नी|दो|दें|दीजि|दे)|कर\s*(?:दो|दें|दीजि)|करना|चाहिए|(?<![a-z])ka?r[wv]a+(?:na|ni|do|o|\s*(?:do|de|den|dijiye|dijie|dena))?(?![a-z])|(?<![a-z])ka?ra+(?:na|ni|\s*(?:do|de|den|dijiye|dijie|dena))(?![a-z])|(?<![a-z])ka?r\s*(?:do|dijiye|dena)|(?<![a-z])karna|chahiye|chaiye|(?<![a-z])(?:book|want|get|please|pls|do my)(?![a-z])/i;
/** He wants it done ("geo tag karwana hai"), and does not ask about it ("geo tag kaise karwaye"). */
export const wantsGeoTag = (text: string): boolean => GEO.test(text) && DO_IT.test(text) && !ASKS.test(text);

/** The property named in the calculator app's message ("संपत्ति: वार्ड 12, सिटी सेंटर, ग्वालियर"), else null. */
export function geoPlaceIn(text: string): string | null {
  const m = text.match(/(?:संपत्ति|property)\s*[:：]\s*(.{3,300})/iu);
  return m ? m[1]!.trim() : null;
}

const LAT = 26.2183;
const LNG = 78.1828;
const NEAR_KM = 20;
/** A pin on the map as words with its link, or null when it is none. */
export function pinText(loc: { latitude?: unknown; longitude?: unknown; name?: unknown; address?: unknown } | null | undefined): string | null {
  const lat = Number(loc?.latitude);
  const lng = Number(loc?.longitude);
  if (!loc || loc.latitude == null || loc.longitude == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const said = [loc.name, loc.address].filter((x) => typeof x === "string" && x.trim()).join(", ");
  return `📍 ${said ? `${said.replace(/\s+/g, " ").slice(0, 200)} ` : ""}https://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

/** A pin (pinText) or a link of a map that he has pasted: always the place, whatever signs are in it. */
export const isPin = (text: string): boolean => /^\s*📍|https?:\/\/(?:maps\.|goo\.gl\/maps|(?:www\.)?google\.[a-z.]+\/maps)/i.test(text);

const REST_OF_DISTRICT =
  /डबरा|(?<![a-z])dab?ra(?![a-z])|भितरवार|bhitar?war|चीनोर|चिनोर|chin+or|घाटीगां?व|घाटीगाँव|ghatiga[ou]n|पिछोर|pichh?ore?|बिलौआ|bill?au[vw]?a|आंतरी|(?<![a-z])aa?ntri(?![a-z])|मोहना|(?<![a-z])mohna(?![a-z])|करहिया|karhiya/i;
/** Where the property is: "town" = the office goes there (also when nothing says otherwise), "district" = the rest of Gwalior, "far" = another district. */
export function geoTagAt(place: string): "town" | "district" | "far" {
  const pin = place.match(/(?:[?&]q=|\/@)(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (pin) {
    const km = Math.hypot((Number(pin[1]) - LAT) * 111, (Number(pin[2]) - LNG) * 99.6);
    return km <= NEAR_KM ? "town" : km <= 70 ? "district" : "far";
  }
  const d = detectDistrict(place);
  if (d && d.key !== "gwalior") return "far";
  return REST_OF_DISTRICT.test(place) ? "district" : "town";
}

const SELF = (c: GeoTagConfig) => `खुद भी कर सकते हैं: संपत्ति पर खड़े होकर संपदा 2.0 ऐप से फ़ोटो लें${c.appUrl ? ` (${c.appUrl})` : ""}।`;

const FEE_LINE = (c: GeoTagConfig) => `शुल्क: ₹${c.fee} प्रति संपत्ति। यह ऑफिस का शुल्क है, सरकारी फ़ीस नहीं।`;
const OFFER = (c: GeoTagConfig) => ["📍 संपत्ति का जियो-टैग हम करवा देंगे। हमारा स्टाफ संपत्ति पर जाकर कर देगा।", FEE_LINE(c)];
export const GEO_PLACE_ASK = "संपत्ति कहाँ है? पता लिखें, या WhatsApp से लोकेशन भेजें।";
/** The offer; the place is asked for, or repeated when the message had it (the calculator app's). */
export const geoTagStart = (place: string | null = null, c = geoTagConfig()): string =>
  [...OFFER(c), "यह सुविधा अभी सिर्फ़ ग्वालियर शहर में है।", place ? `संपत्ति: ${place}` : GEO_PLACE_ASK].join("\n");
/** "kitna lagega" in the middle of the talk. */
export const geoTagFee = (c = geoTagConfig()): string => FEE_LINE(c);

export const GEO_WHEN_ASK = 'स्टाफ कब आए? दिन और समय लिखें, जैसे "कल 11 बजे"।';

export const geoTagNotHere = (at: "district" | "far", c = geoTagConfig()): string =>
  [
    at === "far"
      ? "जियो-टैग की यह सुविधा अभी सिर्फ़ ग्वालियर शहर में है, आपकी संपत्ति के ज़िले में नहीं।"
      : "जियो-टैग की यह सुविधा अभी सिर्फ़ ग्वालियर शहर में है। आपकी बात ऑफिस को बता दी है, वहाँ जाना हो सका तो स्टाफ आपको कॉल करेगा।",
    SELF(c),
  ].join("\n");

export const geoTagDone = (number: number, place: string, when: string, c = geoTagConfig()): string =>
  [
    `✅ जियो-टैग का अनुरोध दर्ज हो गया (नंबर ${number})।`,
    `संपत्ति: ${place}`,
    `समय: ${when}`,
    `शुल्क: ₹${c.fee}`,
    "आने से पहले हमारा स्टाफ आपको कॉल करेगा।",
  ].join("\n");

/** The answer to a question about it. */
export const geoTagAnswer = (c = geoTagConfig()): string =>
  [
    "संपदा 2.0 में रजिस्ट्री के लिए संपत्ति का जियो-टैग (जगह के निशान वाली फ़ोटो) ज़रूरी है।",
    `• हमसे करवाएँ: ₹${c.fee} प्रति संपत्ति, अभी सिर्फ़ ग्वालियर शहर में। करवाने के लिए "जियो-टैग करवाना है" लिखें, या ${c.contact} पर बात करें।`,
    `• खुद करें: संपत्ति पर खड़े होकर संपदा 2.0 ऐप से फ़ोटो लें${c.appUrl ? ` (${c.appUrl})` : ""}`,
  ].join("\n");
