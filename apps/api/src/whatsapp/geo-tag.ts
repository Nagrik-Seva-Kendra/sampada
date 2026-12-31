import { detectDistrict } from "./guideline/districts.js";

/**
 * The property's geo tag for SAMPADA 2.0, done by the office for a fee (the owner, 31-12-2026): Rs 499 a property, paid
 * online only, never in cash. For now only in Gwalior town (REST_OF_DISTRICT, NEAR_KM); all 52 districts are to follow,
 * and everybody is told so. One man of the office does it, and his number is given to whoever asks. Pure: the words and
 * the place; the talk itself -- where, when, then the money -- is kept in front-door.service.ts.
 */
export interface GeoTagConfig {
  contact: string;
  /** Who answers at that number; "" = not said. */
  name: string;
  fee: number;
  appUrl: string | null;
}
const FEE = 499;
const CONTACT = "7880182190";
const NAME = "पवन लोधी";
export function geoTagConfig(): GeoTagConfig {
  const contact = (process.env.GEOTAG_CONTACT ?? CONTACT).replace(/\D/g, "").slice(-10) || CONTACT;
  const fee = Number(process.env.GEOTAG_FEE ?? FEE);
  const appUrl = process.env.GEOTAG_APP_URL?.trim();
  // Another number set on the server belongs to somebody else: his name has to be set with it.
  const name = process.env.GEOTAG_NAME?.trim().slice(0, 60) || (contact === CONTACT ? NAME : "");
  return { contact, name, fee: Number.isFinite(fee) && fee >= 0 ? fee : FEE, appUrl: appUrl && /^https:\/\//.test(appUrl) ? appUrl : null };
}
/** "पवन लोधी (78...)", or the number alone. */
export const geoTagWho = (c = geoTagConfig()): string => (c.name ? `${c.name} (${c.contact})` : c.contact);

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

/** How it is paid: the owner takes no cash for it. */
export const GEO_ONLINE = "भुगतान सिर्फ़ ऑनलाइन, नकद नहीं।";
const SOON = "मध्य प्रदेश के सभी 52 ज़िलों में जल्द शुरू होगी।";
const FEE_LINE = (c: GeoTagConfig) => `शुल्क: ₹${c.fee} प्रति संपत्ति, ${GEO_ONLINE} यह ऑफिस का शुल्क है, सरकारी फ़ीस नहीं।`;
const OFFER = (c: GeoTagConfig) => ["📍 संपत्ति का जियो-टैग हम करवा देंगे। हमारा स्टाफ संपत्ति पर जाकर कर देगा।", FEE_LINE(c)];
export const GEO_PLACE_ASK = "संपत्ति कहाँ है? पता लिखें, या WhatsApp से लोकेशन भेजें।";
/** The offer; the place is asked for, or repeated when the message had it (the calculator app's). */
export const geoTagStart = (place: string | null = null, c = geoTagConfig()): string =>
  [...OFFER(c), `यह सुविधा अभी सिर्फ़ ग्वालियर शहर में है, ${SOON}`, `संपर्क: ${geoTagWho(c)}`, "", place ? `संपत्ति: ${place}` : GEO_PLACE_ASK].join("\n");
/** "kitna lagega" in the middle of the talk. */
export const geoTagFee = (c = geoTagConfig()): string => FEE_LINE(c);

export const GEO_WHEN_ASK = 'स्टाफ कब आए? दिन और समय लिखें, जैसे "कल 11 बजे"।';

export const geoTagNotHere = (at: "district" | "far", c = geoTagConfig()): string =>
  [
    at === "far"
      ? `जियो-टैग की यह सुविधा अभी सिर्फ़ ग्वालियर शहर में है, आपकी संपत्ति के ज़िले में नहीं। ${SOON}`
      : `जियो-टैग की यह सुविधा अभी सिर्फ़ ग्वालियर शहर में है। ${SOON}\nआपकी बात ऑफिस को बता दी है, वहाँ जाना हो सका तो स्टाफ आपको कॉल करेगा।`,
    SELF(c),
  ].join("\n");

export const geoTagDone = (number: number, place: string, when: string, c = geoTagConfig()): string =>
  [
    `✅ जियो-टैग का अनुरोध दर्ज हो गया (नंबर ${number})।`,
    `संपत्ति: ${place}`,
    `समय: ${when}`,
    `शुल्क: ₹${c.fee}, ${GEO_ONLINE}`,
    c.name ? `आने से पहले ${geoTagWho(c)} आपको कॉल करेंगे।` : "आने से पहले हमारा स्टाफ आपको कॉल करेगा।",
  ].join("\n");

/** Below the request: how to send the money. `qr`: these words stand under the QR picture. */
export const geoPayWays = (upi: string, payee: string | null, qr: boolean, c = geoTagConfig()): string =>
  [
    ...(qr ? [`₹${c.fee} भेजने के लिए यह QR किसी भी UPI ऐप से स्कैन करें, या इस UPI ID पर भेजें: ${upi}`] : [`₹${c.fee} इस UPI ID पर भेजें: ${upi}`]),
    ...(payee ? [`ऐप में नाम ${payee} दिखेगा।`] : []),
    "भेज कर उसका स्क्रीनशॉट या UTR नंबर यहीं भेज दें।",
  ].join("\n");
export const GEO_PAID_THANKS = "धन्यवाद 🙏 ऑफिस को बता दिया है। जियो-टैग तय समय पर हो जाएगा।";
export const GEO_PIN_THANKS = "धन्यवाद, लोकेशन स्टाफ को भेज दी है।";
/** For the owner: only he sees his account. */
export const geoPaidAlert = (number: number, place: string, customer: string, utr: string | null, picture: boolean, c = geoTagConfig()): string =>
  [
    picture ? `💰 जियो-टैग (नंबर ${number}): ग्राहक ${customer} ने ₹${c.fee} के लिए यह फ़ोटो भेजी।` : `💰 जियो-टैग (नंबर ${number}): ग्राहक ${customer} ने बताया कि ₹${c.fee} भेज दिए।`,
    ...(utr ? [`UTR: ${utr}`] : []),
    `संपत्ति: ${place.slice(0, 200)}`,
    "अपने खाते में ज़रूर देख लें।",
  ].join("\n");
export const geoPinAlert = (number: number, customer: string, pin: string): string => `📍 जियो-टैग (नंबर ${number}): ग्राहक ${customer} ने संपत्ति की लोकेशन भेजी।\n${pin}`;

/** The answer to a question about it. */
export const geoTagAnswer = (c = geoTagConfig()): string =>
  [
    "संपदा 2.0 में रजिस्ट्री के लिए संपत्ति का जियो-टैग (जगह के निशान वाली फ़ोटो) ज़रूरी है।",
    `• हमसे करवाएँ: ₹${c.fee} प्रति संपत्ति। ${GEO_ONLINE} करवाने के लिए "जियो-टैग करवाना है" लिखें, या ${geoTagWho(c)} से बात करें।`,
    `• खुद करें: संपत्ति पर खड़े होकर संपदा 2.0 ऐप से फ़ोटो लें${c.appUrl ? ` (${c.appUrl})` : ""}`,
    `हमारी यह सुविधा अभी सिर्फ़ ग्वालियर शहर में है, ${SOON}`,
  ].join("\n");
