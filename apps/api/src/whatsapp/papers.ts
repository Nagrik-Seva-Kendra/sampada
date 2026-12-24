/**
 * What the office needs from a customer (owner's list of 24-12-2026: no passport
 * photo; the mobile is the Aadhaar one, an OTP comes on it once). One wording for
 * the bot's draft start, the ready answers and the app's message.
 */
export const PARTY_PAPERS = "आधार, PAN, मोबाइल नंबर (आधार से जुड़ा, उस पर एक बार OTP आएगा), ईमेल ID और माँ का नाम";
export const PROPERTY_PAPERS = "संपत्ति की पुरानी रजिस्ट्री और उससे जुड़े जो भी कागज़ पास हों";

export const DRAFT_HOWTO =
  "ड्राफ्ट के लिए पहले पुरानी रजिस्ट्री की PDF या सभी पन्नों की साफ़ फ़ोटो यहीं भेजें।\n" +
  `साथ में तैयार रखें: ${PARTY_PAPERS}।\n` +
  "बंधक पत्र के लिए बैंक का सैंक्शन लेटर और जिस संपत्ति को बंधक रखना है उसकी रजिस्ट्री भेजें।";
export const LOAN_PAPERS =
  "बंधक पत्र का ड्राफ्ट बनाने के लिए यहीं भेजें:\n" +
  "• बैंक का सैंक्शन लेटर\n" +
  "• जिस संपत्ति को बंधक रखना है उसकी रजिस्ट्री और उससे जुड़े कागज़\n" +
  `साथ में तैयार रखें: ${PARTY_PAPERS}।`;
/** "क्या-क्या कागज़ लगेंगे". */
export const PAPERS_TEXT =
  "रजिस्ट्री के लिए ये चाहिए:\n" +
  "• क्रेता और विक्रेता का आधार और PAN\n" +
  "• मोबाइल नंबर (आधार से जुड़ा, उस पर एक बार OTP आएगा)\n" +
  "• ईमेल ID\n" +
  "• माँ का नाम\n" +
  `• ${PROPERTY_PAPERS}\n` +
  "• 2 गवाह, अपने आधार के साथ\n" +
  "पुरानी रजिस्ट्री की PDF या साफ़ फ़ोटो यहीं भेज दें, बाकी एक-एक करके पूछ लेंगे।";
/** After the app's estimate: what to send now. */
export const APP_PAPERS =
  "अब रजिस्ट्री शुरू करने के लिए यहीं भेजिए:\n" +
  `1. ${PROPERTY_PAPERS} (PDF या साफ़ फ़ोटो)\n` +
  "2. क्रेता और विक्रेता का आधार और PAN\n" +
  "3. मोबाइल नंबर (आधार से जुड़ा, उस पर एक बार OTP आएगा)\n" +
  "4. ईमेल ID और माँ का नाम\n" +
  "पहले पुरानी रजिस्ट्री भेजिए, बाकी एक-एक करके पूछ लेंगे।";
