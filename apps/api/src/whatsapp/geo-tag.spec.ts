import { DEFAULT_ATTENDANCE_SETTINGS } from "@sampada/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { faqAnswer } from "./customer-faq.js";
import { FrontDoorService } from "./front-door.service.js";
import { geoPlaceIn, geoTagAt, geoTagConfig, isPin, pinText, wantsGeoTag } from "./geo-tag.js";

const PHONE = "919876500001";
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
  it("the fee is 251 a property, and the answer to a question says where", () => {
    expect(geoTagConfig().fee).toBe(251);
    const text = faqAnswer("geo tag kya hai")!.text;
    expect(text).toContain("₹251 प्रति संपत्ति, अभी सिर्फ़ ग्वालियर शहर में");
    expect(text).toContain("7222901063");
    vi.stubEnv("GEOTAG_FEE", "nonsense");
    expect(geoTagConfig().fee).toBe(251);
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
  function world() {
    const contact: Record<string, any> = { phone: PHONE, state: null };
    const prisma = {
      waContact: {
        findUnique: async () => ({ ...contact }),
        upsert: async (a: any) => Object.assign(contact, a.update),
        update: async (a: any) => Object.assign(contact, a.data),
        updateMany: async () => ({ count: 0 }),
      },
    };
    const outbox = { alertOwners: vi.fn(async (_: string) => 1), post: vi.fn(async () => ({ ok: false })) };
    const callbacks = { create: vi.fn(async (_: any) => ({ number: 7 })) };
    const followups = { reply: vi.fn(async () => null) };
    const attendance = { settings: async () => DEFAULT_ATTENDANCE_SETTINGS, holidays: async () => [] };
    const front = new FrontDoorService(prisma as any, outbox as any, {} as any, {} as any, callbacks as any, followups as any, attendance as any);
    return { contact, outbox, callbacks, say: async (t: string, now = NOW) => (await front.handle(PHONE, t, async () => null, now)).replies.join("\n") };
  }

  it("where, when, then a request with its number for the staff", async () => {
    const w = world();
    const first = await w.say("geo tag karwana hai");
    expect(first).toContain("₹251 प्रति संपत्ति");
    expect(first).toContain("सरकारी फ़ीस नहीं");
    expect(first).toContain("सिर्फ़ ग्वालियर शहर में");
    expect(first).toContain("संपत्ति कहाँ है?");
    expect(await w.say("kitna lagega")).toContain("₹251");
    expect(await w.say("DD Nagar, sector 3")).toContain("स्टाफ कब आए?");
    const done = await w.say("kal 11 baje");
    expect(done).toContain("नंबर 7");
    expect(done).toContain("DD Nagar, sector 3");
    expect(done).toContain("₹251");
    expect(w.callbacks.create).toHaveBeenCalledWith(expect.objectContaining({ phone: PHONE, purpose: "जियो-टैग (₹251): DD Nagar, sector 3", preferredText: "kal 11 baje", source: "whatsapp" }));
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
    expect(await far.say("Bhopal arera colony")).toContain("आपकी संपत्ति के ज़िले में नहीं");
    expect(far.outbox.alertOwners).not.toHaveBeenCalled();
    expect(far.callbacks.create).not.toHaveBeenCalled();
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
