import { DEFAULT_ATTENDANCE_SETTINGS } from "@sampada/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { faqAnswer } from "./customer-faq.js";
import { FrontDoorService } from "./front-door.service.js";
import { readDraftPay } from "./draft-pay.js";
import { geoPayWays, geoPlaceIn, geoTagAt, geoTagConfig, geoTagDone, geoTagWho, isPin, pinText, wantsGeoTag } from "./geo-tag.js";

const PHONE = "919876500001";
const OWNER = "919876500002";
const NOW = new Date("2026-12-28T11:00:00+05:30");
afterEach(() => vi.unstubAllEnvs());

describe("geo tag: words and places", () => {
  it.each([
    "geo tag karwana hai", "geotag karana h", "jio tag kra do", "geo tag kar do", "जियो टैग करवाना है", "जियो-टैग करा दीजिए",
    "please geo tag my plot", "geo tag krwana hai mujhe apne plot ka", "property ka geo tag chahiye", "जियो-टैग करवाना है\nसंपत्ति: वार्ड 12, ग्वालियर",
  ])("wants it done: %s", (t) => expect(wantsGeoTag(t)).toBe(true));
  it.each(["geo tag kya hai", "geo tag kaise karwaye", "geo tag karwana zaroori hai kya", "geo tag karwane ka kitna lagega", "जियो टैग फोटो कैसे लें", "registry karwana hai", "is geo tag needed"])(
    "only asks, or something else: %s",
    (t) => expect(wantsGeoTag(t)).toBe(false),
  );
  it("the fee is 499 a property, online only, and the answer to a question says where and whom to call", () => {
    expect(geoTagConfig().fee).toBe(499);
    const text = faqAnswer("geo tag kya hai")!.text;
    expect(text).toContain("₹499 प्रति संपत्ति। भुगतान सिर्फ़ ऑनलाइन, नकद नहीं।");
    expect(text).toContain("अभी सिर्फ़ ग्वालियर शहर में है, मध्य प्रदेश के सभी 52 ज़िलों में जल्द शुरू होगी");
    expect(text).toContain(geoTagWho());
    expect(geoTagWho()).toMatch(/^\S.+ \(7880182190\)$/);
    vi.stubEnv("GEOTAG_FEE", "nonsense");
    expect(geoTagConfig().fee).toBe(499);
  });
  it("another number set on the server is not given with the first man's name", () => {
    vi.stubEnv("GEOTAG_CONTACT", "98765 00099");
    expect(geoTagWho()).toBe("9876500099");
    expect(geoTagDone(3, "DD Nagar", "कल")).toContain("हमारा स्टाफ आपको कॉल करेगा");
    vi.stubEnv("GEOTAG_NAME", "रमेश");
    expect(geoTagWho()).toBe("रमेश (9876500099)");
  });
  it("Gwalior town, the rest of the district, another district", () => {
    for (const p of ["DD Nagar, Gwalior", "सिटी सेंटर ग्वालियर", "Morar", "मकान नं 12, विनय नगर", "Datia Road, Gwalior"]) expect(geoTagAt(p)).toBe("town");
    for (const p of ["Dabra ward 5", "भितरवार", "gram Chinor, Gwalior", "घाटीगाँव"]) expect(geoTagAt(p)).toBe("district");
    for (const p of ["Arera colony Bhopal", "इंदौर में प्लॉट"]) expect(geoTagAt(p)).toBe("far");
    expect(geoTagAt(pinText({ latitude: 26.2124, longitude: 78.1772 })!)).toBe("town");
    expect(geoTagAt(pinText({ latitude: 25.8892, longitude: 78.3325, name: "Dabra" })!)).toBe("district");
    expect(geoTagAt(pinText({ latitude: 23.2599, longitude: 77.4126 })!)).toBe("far");
    expect(pinText({ latitude: "x", longitude: 1 })).toBeNull();
    expect(pinText(undefined)).toBeNull();
    expect(isPin("https://maps.app.goo.gl/AbCd12?g_st=aw")).toBe(true);
    expect(isPin("DD Nagar, Gwalior")).toBe(false);
    expect(geoTagAt("https://www.google.com/maps/@23.2599,77.4126,15z")).toBe("far");
    expect(geoPlaceIn("जियो-टैग करवाना है\nसंपत्ति: वार्ड 12, सिटी सेंटर, ग्वालियर")).toBe("वार्ड 12, सिटी सेंटर, ग्वालियर");
    expect(geoPlaceIn("geo tag karwana hai")).toBeNull();
  });
});

describe("geo tag: the talk", () => {
  function world(upi: string | null = null) {
    const contact: Record<string, any> = { phone: PHONE, state: null };
    const prisma = {
      waContact: {
        findUnique: async () => ({ ...contact }),
        upsert: async (a: any) => Object.assign(contact, a.update),
        update: async (a: any) => Object.assign(contact, a.data),
        updateMany: async () => ({ count: 0 }),
      },
    };
    const outbox = {
      alertOwners: vi.fn(async (_: string) => 1),
      post: vi.fn(async () => ({ ok: false })),
      sendPicture: vi.fn(async (_to: string, _b: Buffer, _m: string, _f: string, _c: string) => true),
      deliverDirect: vi.fn(async () => ({ status: "SENT", via: "text", reason: null })),
      ownerNumbers: async () => [OWNER],
    };
    const callbacks = { create: vi.fn(async (_: any) => ({ number: 7 })) };
    const followups = { reply: vi.fn(async () => null) };
    const attendance = { settings: async () => DEFAULT_ATTENDANCE_SETTINGS, holidays: async () => [] };
    const none = undefined;
    const pay = { settings: async () => readDraftPay({ price: 99, upi, payee: upi ? "RAMESH KUMAR" : null }) };
    const front = new FrontDoorService(prisma as any, outbox as any, {} as any, {} as any, callbacks as any, followups as any, attendance as any, none, none, none, none, none, none, pay as any);
    return { front, contact, outbox, callbacks, say: async (t: string, now = NOW) => (await front.handle(PHONE, t, async () => null, now)).replies.join("\n") };
  }

  it("where, when, then a request with its number for the staff", async () => {
    const w = world();
    const first = await w.say("geo tag karwana hai");
    expect(first).toContain("₹499 प्रति संपत्ति, भुगतान सिर्फ़ ऑनलाइन, नकद नहीं।");
    expect(first).toContain("सभी 52 ज़िलों में जल्द शुरू होगी");
    expect(first).toContain(geoTagWho());
    expect(first).toContain("सरकारी फ़ीस नहीं");
    expect(first).toContain("सिर्फ़ ग्वालियर शहर में");
    expect(first).toContain("संपत्ति कहाँ है?");
    expect(await w.say("kitna lagega")).toContain("₹499");
    expect(await w.say("DD Nagar, sector 3")).toContain("स्टाफ कब आए?");
    const done = await w.say("kal 11 baje");
    expect(done).toContain("नंबर 7");
    expect(done).toContain("DD Nagar, sector 3");
    expect(done).toContain("₹499, भुगतान सिर्फ़ ऑनलाइन, नकद नहीं");
    expect(done).toContain(`${geoTagWho()} आपको कॉल करेंगे`);
    expect(w.callbacks.create).toHaveBeenCalledWith(expect.objectContaining({ phone: PHONE, staffPhone: "7880182190", purpose: "जियो-टैग (₹499): DD Nagar, sector 3", preferredText: "kal 11 baje", source: "whatsapp" }));
    expect((w.callbacks.create.mock.calls[0]![0].preferredAt as Date).toISOString()).toBe("2026-12-29T05:30:00.000Z");
    expect(w.contact.state).toBeNull();
  });

  it("the calculator app's message has the place in it", async () => {
    const w = world();
    const r = await w.say("जियो-टैग करवाना है\nसंपत्ति: वार्ड 12, सिटी सेंटर, ग्वालियर");
    expect(r).toContain("संपत्ति: वार्ड 12, सिटी सेंटर, ग्वालियर");
    expect(r).toContain("स्टाफ कब आए?");
    await w.say("परसों शाम");
    expect(w.callbacks.create).toHaveBeenCalledWith(expect.objectContaining({ purpose: expect.stringContaining("सिटी सेंटर") }));
  });

  it("a pin near the town goes on, one in Dabra goes to the owner, another district is told so", async () => {
    const near = world();
    await near.say("geo tag karwana hai");
    expect(await near.say(pinText({ latitude: 26.2124, longitude: 78.1772 })!)).toContain("स्टाफ कब आए?");
    const dabra = world();
    await dabra.say("geo tag karwana hai");
    expect(await dabra.say("Dabra ward 5")).toContain("अभी सिर्फ़ ग्वालियर शहर में");
    expect(dabra.outbox.alertOwners).toHaveBeenCalledWith(expect.stringContaining("Dabra ward 5"));
    expect(dabra.contact.state).toBeNull();
    const far = world();
    await far.say("geo tag karwana hai");
    const there = await far.say("Bhopal arera colony");
    expect(there).toContain("आपकी संपत्ति के ज़िले में नहीं");
    expect(there).toContain("सभी 52 ज़िलों में जल्द शुरू होगी");
    expect(far.outbox.alertOwners).not.toHaveBeenCalled();
    expect(far.callbacks.create).not.toHaveBeenCalled();
  });

  describe("the money: online only", () => {
    const asked = async (upi: string | null = "office@okbank") => {
      const w = world(upi);
      await w.say("geo tag karwana hai");
      await w.say("DD Nagar, sector 3");
      return { ...w, last: await w.say("kal 11 baje") };
    };

    it("the QR goes with the request's number, for 499 rupees and not for a draft's 99", async () => {
      const w = await asked();
      expect(w.last).toBe(""); // everything stands under the picture
      const [to, , mime, , words] = w.outbox.sendPicture.mock.calls[0]!;
      expect([to, mime]).toEqual([PHONE, "image/png"]);
      expect(words).toContain("नंबर 7");
      expect(words).toContain("₹499 भेजने के लिए यह QR");
      expect(words).toContain("office@okbank");
      expect(words).toContain("RAMESH KUMAR");
      expect([...words].length).toBeLessThan(1024);
      expect(w.contact.state).toMatchObject({ mode: "geotag", step: "PAY", number: 7 });
    });
    it("a picture that does not go: the UPI ID in words", async () => {
      const w = world("office@okbank");
      w.outbox.sendPicture.mockResolvedValue(false);
      await w.say("geo tag karwana hai");
      await w.say("DD Nagar, sector 3");
      const last = await w.say("kal 11 baje");
      expect(last).toContain("₹499 इस UPI ID पर भेजें: office@okbank");
      expect(last).not.toContain("QR");
    });
    it("no UPI ID yet: the request alone, and nothing is waited for", async () => {
      const w = await asked(null);
      expect(w.last).toContain("₹499, भुगतान सिर्फ़ ऑनलाइन");
      expect(w.outbox.sendPicture).not.toHaveBeenCalled();
      expect(w.contact.state).toBeNull();
    });
    it("he says that he has paid: the owner is told to look, the bot does not say that it has come", async () => {
      const w = await asked();
      const r = await w.say("paise bhej diye");
      expect(r).toContain("ऑफिस को बता दिया है");
      expect(r).not.toMatch(/मिल गए|आ गए/);
      expect(w.outbox.alertOwners).toHaveBeenLastCalledWith(expect.stringMatching(/जियो-टैग \(नंबर 7\)[\s\S]*₹499 भेज दिए[\s\S]*DD Nagar[\s\S]*अपने खाते में ज़रूर देख लें/));
      expect(w.contact.state).toBeNull();
    });
    it("the screenshot goes to the owner; a PDF without a word of money, and a photo a day later, are other papers", async () => {
      const file = { buf: Buffer.from("x"), mime: "image/jpeg", key: "whatsapp/none/x.jpg" } as any;
      const w = await asked();
      expect(await w.front.geoPhoto(PHONE, { ...file, mime: "application/pdf" }, "", NOW)).toBeNull();
      expect(await w.front.geoPhoto(PHONE, file, "", new Date(NOW.getTime() + 2 * 24 * 3600_000))).toBeNull();
      const r = await w.front.geoPhoto(PHONE, file, "", NOW);
      expect(r![0]).toContain("ऑफिस को बता दिया है");
      expect(w.outbox.sendPicture).toHaveBeenLastCalledWith(OWNER, file.buf, "image/jpeg", "payment.jpg", expect.stringContaining("₹499 के लिए यह फ़ोटो"));
      expect(w.contact.state).toBeNull();
      expect(await w.front.geoPhoto(PHONE, file, "", NOW)).toBeNull();
    });
    it("the QR once more, the place on the map, another property; anything else is answered as always", async () => {
      const w = await asked();
      expect(await w.say("QR fir se bhejo")).toBe("");
      expect(w.outbox.sendPicture).toHaveBeenCalledTimes(2);
      expect(await w.say(pinText({ latitude: 26.2124, longitude: 78.1772 })!)).toContain("लोकेशन स्टाफ को भेज दी");
      expect(w.outbox.deliverDirect).toHaveBeenCalledWith("917880182190", expect.stringContaining("maps.google.com"), null);
      expect(w.contact.state).toMatchObject({ step: "PAY" });
      expect(await w.say("ek aur geo tag karwana hai")).toContain("संपत्ति कहाँ है?");
      expect(w.contact.state).toMatchObject({ step: "PLACE" });
    });
    it("cancel ends it", async () => {
      const w = await asked();
      await w.say("cancel");
      expect(w.contact.state).toBeNull();
    });
    it("words without a QR name the ID and no picture", () => {
      expect(geoPayWays("a@bc", null, false)).toBe("₹499 इस UPI ID पर भेजें: a@bc\nभेज कर उसका स्क्रीनशॉट या UTR नंबर यहीं भेज दें।");
    });
  });

  it("cancel, a greeting or a day's silence leaves it", async () => {
    const w = world();
    await w.say("geo tag karwana hai");
    await w.say("cancel");
    expect(w.contact.state).toBeNull();
    await w.say("geo tag karwana hai");
    await w.say("hello");
    expect(w.contact.state).toBeNull();
    await w.say("geo tag karwana hai");
    await w.say("DD Nagar", new Date(NOW.getTime() + 3 * 24 * 3600_000));
    expect(w.contact.state?.mode).not.toBe("geotag");
    expect(w.callbacks.create).not.toHaveBeenCalled();
  });
});
