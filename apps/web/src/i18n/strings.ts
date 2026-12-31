import type { Language } from "@sampada/shared";
import { attendanceStrings } from "./attendanceStrings";
import { registryStrings } from "./registryStrings";
import { callStrings } from "./callStrings";
import { chatStrings } from "./chatStrings";
import { aiStrings } from "./aiStrings";
import { colonyStrings } from "./colonyStrings";
import { homeStrings } from "./homeStrings";
import { taskStrings } from "./taskStrings";
import { waStrings } from "./waStrings";

/**
 * Bilingual string dictionary (EN / Hindi). Drive UI copy from keys, never
 * duplicated DOM. Devanagari falls back to Noto Sans Devanagari (see theme.css).
 */
export const strings = {
  phone: { en: "78984 75648", hi: "78984 75648" },
  email: { en: "anujshrm325@gmail.com", hi: "anujshrm325@gmail.com" },
  login: { en: "Login", hi: "लॉगिन" },
  dark: { en: "Dark", hi: "डार्क" },
  light: { en: "Light", hi: "लाइट" },

  brandName: { en: "Nagrik Seva Kendra", hi: "नागरिक सेवा केंद्र" },
  // Under the name on the login page: a licensed private office, not the government.
  brandFoot: {
    en: "Licensed Service Provider, Registration & Stamps Department, M.P.",
    hi: "लाइसेंसधारी सेवा प्रदाता, पंजीयन एवं मुद्रांक विभाग, म.प्र.",
  },
  brandSub: {
    en: "G-11,12 Millenium Plaza, University Road,\nGovindpuri, Gwalior, M.P.",
    hi: "G-11,12 मिलेनियम प्लाज़ा, यूनिवर्सिटी रोड,\nगोविंदपुरी, ग्वालियर, म.प्र.",
  },

  navHome: { en: "Home", hi: "होम" },
  navGuideline: { en: "Guideline", hi: "गाइडलाइन" },
  navContact: { en: "Contact Us", hi: "संपर्क करें" },
  navDeeds: { en: "My All Deeds", hi: "मेरे सभी विलेख" },

  heroKicker: {
    en: "Official guideline rates · 52 districts",
    hi: "सरकारी गाइडलाइन दरें · 52 जिले",
  },
  heroTitle: {
    en: "Official guideline rates & property deeds — in one trusted portal.",
    hi: "सरकारी गाइडलाइन दरें और संपत्ति विलेख — एक विश्वसनीय पोर्टल पर।",
  },
  heroSub: {
    en: "Find official collector guideline rates for every district and understand every major deed — clearly and bilingually.",
    hi: "हर जिले के लिए सरकारी कलेक्टर गाइडलाइन दरें पाएँ और हर प्रमुख विलेख को समझें — स्पष्ट और द्विभाषी।",
  },

  captionTitle: { en: "Verified property records", hi: "सत्यापित संपत्ति रिकॉर्ड" },
  captionValued: { en: "2.4L+ records", hi: "2.4L+ रिकॉर्ड" },

  servicesTitle: {
    en: "Everything you need for property & registry",
    hi: "संपत्ति और रजिस्ट्री के लिए सब कुछ",
  },
  svcGuideline: { en: "Guideline Rates", hi: "गाइडलाइन दरें" },
  svcGuidelineDesc: { en: "Official rates 2016–2026.", hi: "सरकारी दरें 2016–2026।" },
  svcDeeds: { en: "Deeds & Instruments", hi: "विलेख व दस्तावेज़" },
  svcDeedsDesc: {
    en: "Sale, lease, partition & more — explained.",
    hi: "विक्रय, पट्टा, विभाजन व अन्य — सरल भाषा में।",
  },
  svcDeed: { en: "Deed Management", hi: "विलेख प्रबंधन" },
  svcDeedDesc: {
    en: "Create, print & manage deeds.",
    hi: "विलेख बनाएं, प्रिंट करें और प्रबंधित करें।",
  },

  testimonialsTitle: { en: "What our clients say", hi: "हमारे क्लाइंट्स क्या कहते हैं" },
  testimonialsSub: {
    en: "Real experiences from citizens who used our guideline-rate and deed services.",
    hi: "गाइडलाइन दरों और विलेख सेवाओं का उपयोग करने वाले नागरिकों के असली अनुभव।",
  },

  authUsername: { en: "Email or username", hi: "ईमेल या यूज़रनेम" },
  authPassword: { en: "Password", hi: "पासवर्ड" },
  authLogin: { en: "Login", hi: "लॉगिन" },
  authLogout: { en: "Logout", hi: "लॉगआउट" },
  authSignupLink: { en: "New employee? Sign up", hi: "नए कर्मचारी? साइन अप करें" },
  authSignupTitle: { en: "Employee Sign Up", hi: "कर्मचारी साइन अप" },
  authPhone: { en: "Mobile number", hi: "मोबाइल नंबर" },
  authJoinCode: { en: "Organization join code", hi: "संस्था जॉइन कोड" },
  authSignupSubmit: { en: "Submit request", hi: "अनुरोध भेजें" },
  authSignupSuccess: {
    en: "Request submitted. You can log in once the admin approves it.",
    hi: "अनुरोध भेजा गया। एडमिन की मंजूरी के बाद आप लॉगिन कर सकेंगे।",
  },
  authBackToLogin: { en: "← Back to login", hi: "← लॉगिन पर वापस जाएं" },
  authSendOtp: { en: "Send code", hi: "कोड भेजें" },
  authResendOtp: { en: "Resend code", hi: "कोड दोबारा भेजें" },
  authOtpSent: { en: "Code sent — check your email.", hi: "कोड भेज दिया गया — अपना ईमेल देखें।" },
  authOtpLabel: { en: "Email verification code", hi: "ईमेल सत्यापन कोड" },
  authOtpPlaceholder: { en: "6-digit code", hi: "6-अंकों का कोड" },
  authVerifyOtp: { en: "Verify OTP", hi: "OTP सत्यापित करें" },
  authOtpVerified: { en: "Email verified.", hi: "ईमेल सत्यापित हो गया।" },
  authOrgSignupLink: { en: "New organization? Create one", hi: "नई संस्था? बनाएं" },
  authOrgSignupTitle: { en: "Create Your Organization", hi: "अपनी संस्था बनाएं" },
  authOrgName: { en: "Organization name", hi: "संस्था का नाम" },
  authOrgSignupSubmit: { en: "Create organization", hi: "संस्था बनाएं" },
  authAcceptInviteTitle: { en: "Accept Invitation", hi: "आमंत्रण स्वीकार करें" },
  authAcceptInviteMissingToken: {
    en: "This link is missing its token. Ask the person who invited you to send a new invite.",
    hi: "इस लिंक में टोकन नहीं है। जिसने आपको आमंत्रित किया है उनसे नया आमंत्रण भेजने के लिए कहें।",
  },
  authAcceptInviteSubmit: { en: "Accept and create account", hi: "स्वीकार करें और खाता बनाएं" },
  transferConfirmTitle: { en: "Confirm Ownership Transfer", hi: "स्वामित्व हस्तांतरण की पुष्टि करें" },
  transferConfirmMissingToken: {
    en: "This link is missing its token. Ask the current owner to send a new transfer request.",
    hi: "इस लिंक में टोकन नहीं है। मौजूदा मालिक से नया हस्तांतरण अनुरोध भेजने के लिए कहें।",
  },
  transferConfirmPrompt: {
    en: "You've been nominated to become the new owner of this organization. This takes effect immediately.",
    hi: "आपको इस संस्था का नया मालिक बनने के लिए नामांकित किया गया है। यह तुरंत प्रभावी होगा।",
  },
  transferConfirmSubmit: { en: "Confirm transfer", hi: "हस्तांतरण की पुष्टि करें" },
  transferConfirmSuccess: {
    en: "Ownership transferred. Please sign in again to continue.",
    hi: "स्वामित्व हस्तांतरित हो गया। जारी रखने के लिए कृपया दोबारा लॉगिन करें।",
  },
  navEmployeeRequests: { en: "Employee Requests", hi: "कर्मचारी अनुरोध" },
  empReqEmpty: { en: "No pending employee signups.", hi: "कोई लंबित कर्मचारी साइन अप नहीं।" },
  reqApprove: { en: "Approve", hi: "स्वीकृत करें" },
  reqReject: { en: "Reject", hi: "अस्वीकार करें" },
  reqRejectConfirm: {
    en: "Reject and delete this signup request?",
    hi: "इस साइन अप अनुरोध को अस्वीकार करके हटाएं?",
  },
  reqRequestedOn: { en: "Requested on", hi: "अनुरोध तिथि" },
  reqActionFailed: { en: "That didn't go through — please retry.", hi: "यह नहीं हुआ — पुनः प्रयास करें।" },
  empViewDetails: { en: "View Details", hi: "विवरण देखें" },
  empHideDetails: { en: "Hide Details", hi: "विवरण छुपाएं" },
  empUsername: { en: "Username", hi: "यूज़रनेम" },
  resetSendLink: { en: "Send password reset link", hi: "पासवर्ड रीसेट लिंक भेजें" },
  resetSending: { en: "Generating…", hi: "बनाया जा रहा है…" },
  resetLinkCopy: { en: "Copy", hi: "कॉपी करें" },
  resetLinkCopied: { en: "Copied", hi: "कॉपी हो गया" },
  resetLinkEmailed: { en: "Also emailed to the user.", hi: "उपयोगकर्ता को ईमेल भी किया गया।" },
  resetLinkNotEmailed: {
    en: "Email not configured — share this link with the user.",
    hi: "ईमेल कॉन्फ़िगर नहीं है — यह लिंक उपयोगकर्ता को साझा करें।",
  },
  resetLinkExpiry: { en: "Link expires in 1 hour.", hi: "लिंक 1 घंटे में समाप्त होगा।" },
  resetLinkFailed: { en: "Couldn't create a reset link.", hi: "रीसेट लिंक नहीं बन सका।" },
  reqActiveEmployees: { en: "Active Employees", hi: "सक्रिय कर्मचारी" },
  reqActiveEmpty: { en: "None yet.", hi: "अभी कोई नहीं।" },
  reqDiscontinue: { en: "Discontinue", hi: "सेवा बंद करें" },
  reqReactivate: { en: "Reactivate", hi: "पुनः सक्रिय करें" },
  reqDiscontinueConfirm: {
    en: "Discontinue this account? They won't be able to log in until you reactivate it.",
    hi: "इस खाते की सेवा बंद करें? जब तक आप इसे पुनः सक्रिय न करें, यह लॉगिन नहीं कर सकेगा।",
  },
  reqStatusActive: { en: "Active", hi: "सक्रिय" },
  reqStatusInactive: { en: "Discontinued", hi: "सेवा बंद" },

  // Manage Team (admin)
  navManageTeam: { en: "Manage Team", hi: "टीम प्रबंधन" },
  teamTabRequests: { en: "Requests", hi: "अनुरोध" },
  teamTabUsers: { en: "User Management", hi: "उपयोगकर्ता प्रबंधन" },
  teamCreateUser: { en: "Add User", hi: "+ उपयोगकर्ता जोड़ें" },
  teamUsersCount: { en: "team members", hi: "टीम सदस्य" },
  teamUsersEmpty: { en: "No team members yet.", hi: "अभी कोई टीम सदस्य नहीं।" },
  teamRoleEmployee: { en: "Employee", hi: "कर्मचारी" },
  teamRoleAdmin: { en: "Admin", hi: "एडमिन" },
  addUserTitle: { en: "Add New User", hi: "नया उपयोगकर्ता जोड़ें" },
  addUserRole: { en: "Role", hi: "भूमिका" },
  addUserUsername: { en: "Username (optional)", hi: "यूज़रनेम (वैकल्पिक)" },
  addUserUsernamePlaceholder: {
    en: "Login username — they can set their own later",
    hi: "लॉगिन यूज़रनेम — वे बाद में स्वयं सेट कर सकते हैं",
  },
  addUserSubmit: { en: "Create user", hi: "उपयोगकर्ता बनाएं" },
  addUserSuccess: {
    en: "User created. They can log in with their email/username and password.",
    hi: "उपयोगकर्ता बन गया। वे अपने ईमेल/यूज़रनेम और पासवर्ड से लॉगिन कर सकते हैं।",
  },
  addUserDone: { en: "Done", hi: "हो गया" },
  editUserEdit: { en: "Edit", hi: "संपादित करें" },
  editUserTitle: { en: "Edit User", hi: "उपयोगकर्ता संपादित करें" },
  editUserNewPassword: { en: "New password", hi: "नया पासवर्ड" },
  editUserNewPasswordHint: {
    en: "Leave blank to keep current password",
    hi: "वर्तमान पासवर्ड रखने के लिए खाली छोड़ें",
  },
  editUserSubmit: { en: "Save changes", hi: "परिवर्तन सहेजें" },

  // Invites (admin)
  teamTabInvites: { en: "Invites", hi: "आमंत्रण" },
  inviteEmailLabel: { en: "Email", hi: "ईमेल" },
  inviteRoleLabel: { en: "Role", hi: "भूमिका" },
  inviteCreateSubmit: { en: "Send invite", hi: "आमंत्रण भेजें" },
  inviteRevoke: { en: "Revoke", hi: "रद्द करें" },
  inviteRevokeConfirm: {
    en: "Revoke this invite? The link will stop working.",
    hi: "इस आमंत्रण को रद्द करें? लिंक काम करना बंद कर देगा।",
  },
  inviteExpiresOn: { en: "expires", hi: "समाप्ति" },
  inviteCreatedOn: { en: "sent", hi: "भेजा गया" },
  inviteEmpty: { en: "No live invites.", hi: "कोई सक्रिय आमंत्रण नहीं।" },
  inviteLinkCopy: { en: "Copy", hi: "कॉपी करें" },
  inviteLinkCopied: { en: "Copied", hi: "कॉपी हो गया" },
  inviteLinkEmailed: { en: "Also emailed to them.", hi: "उन्हें ईमेल भी किया गया।" },
  inviteLinkNotEmailed: {
    en: "Email not configured — share this link with them.",
    hi: "ईमेल कॉन्फ़िगर नहीं है — यह लिंक उनके साथ साझा करें।",
  },
  teamTabOwnership: { en: "Ownership", hi: "स्वामित्व" },
  transferNomineeLabel: { en: "Nominate an admin as the new owner", hi: "नए मालिक के रूप में एक एडमिन नामांकित करें" },
  transferNomineePlaceholder: { en: "Choose an admin…", hi: "एक एडमिन चुनें…" },
  transferCreateSubmit: { en: "Send transfer request", hi: "हस्तांतरण अनुरोध भेजें" },
  transferCancel: { en: "Cancel", hi: "रद्द करें" },
  transferCancelConfirm: {
    en: "Cancel this ownership transfer? The link will stop working.",
    hi: "इस स्वामित्व हस्तांतरण को रद्द करें? लिंक काम करना बंद कर देगा।",
  },
  transferEmpty: { en: "No pending ownership transfer.", hi: "कोई लंबित स्वामित्व हस्तांतरण नहीं।" },

  // Deeds
  deedsTitle: { en: "Deeds & instruments", hi: "विलेख व दस्तावेज़" },
  deedsSubtitle: {
    en: "The major registrable instruments in Madhya Pradesh — what each deed does, when to use it, and the documents you'll need.",
    hi: "मध्य प्रदेश के प्रमुख पंजीकरण-योग्य दस्तावेज़ — प्रत्येक विलेख क्या करता है, कब उपयोग होता है, और कौन से दस्तावेज़ लगेंगे।",
  },
  deedsSamplesHead: { en: "Deeds", hi: "विलेख" },
  deedsCreateBtn: { en: "Create New Deed", hi: "नया विलेख बनाएं" },
  deedsActionPlaceholder: { en: "Action", hi: "कार्रवाई" },
  deedsViewDeed: { en: "View Deed", hi: "विलेख देखें" },
  deedsEditDeed: { en: "Edit Deed", hi: "विलेख संपादित करें" },
  deedsNewDeedTitle: { en: "New Deed", hi: "नया विलेख" },
  deedsUntitledTitle: { en: "Untitled deed", hi: "बिना शीर्षक विलेख" },
  deedsTitlePlaceholder: { en: "Enter a title for this deed", hi: "इस विलेख का शीर्षक दर्ज करें" },
  deedsPrintDeed: { en: "Print Deed", hi: "विलेख प्रिंट करें" },
  deedsDeleteDeed: { en: "Delete Deed", hi: "विलेख हटाएं" },
  deedsDeleteTitle: { en: "Delete deed?", hi: "विलेख हटाएं?" },
  deedsDeleteConfirm: {
    en: "This will permanently delete the deed. This cannot be undone.",
    hi: "यह विलेख को स्थायी रूप से हटा देगा। यह पूर्ववत नहीं किया जा सकता।",
  },
  deedsDeleting: { en: "Deleting…", hi: "हटाया जा रहा है…" },
  deedsDeleteFailed: {
    en: "Couldn't delete the deed — please retry.",
    hi: "विलेख हटाया नहीं जा सका — पुनः प्रयास करें।",
  },
  cancel: { en: "Cancel", hi: "रद्द करें" },
  deedsCreateDeedOption: { en: "Create Deed", hi: "विलेख बनाएं" },
  deedsCreateNamePrompt: { en: "Enter deed name", hi: "विलेख का नाम दर्ज करें" },
  deedsActionGroupView: { en: "View", hi: "देखें" },
  deedsActionGroupManage: { en: "Manage", hi: "प्रबंधन" },
  deedsActionGroupPrint: { en: "Print", hi: "प्रिंट" },
  deedsCreateChooseType: { en: "Choose a deed type", hi: "विलेख प्रकार चुनें" },
  deedsCloseTab: { en: "Close tab", hi: "टैब बंद करें" },
  deedsSaved: { en: "Saved.", hi: "सहेजा गया।" },
  deedsColId: { en: "S. No.", hi: "क्र.सं." },
  deedsColDate: { en: "Date", hi: "दिनांक" },
  deedsColName: { en: "Deed Name", hi: "विलेख नाम" },
  deedsColCategory: { en: "Category", hi: "श्रेणी" },
  deedsColStatus: { en: "Status", hi: "स्थिति" },
  deedsColUser: { en: "User", hi: "उपयोगकर्ता" },
  deedsColUpdate: { en: "Update", hi: "अपडेट" },
  deedsSearchPlaceholder: { en: "Search by name…", hi: "नाम से खोजें…" },
  deedsSearchEmpty: { en: "No deeds match your search.", hi: "आपकी खोज से कोई विलेख मेल नहीं खाता।" },
  navAllDeedDetails: { en: "All Deeds", hi: "सभी विलेख" },
  allDeedsKicker: { en: "Deed Management", hi: "विलेख प्रबंधन" },
  allDeedsTitle: { en: "All Deeds", hi: "सभी विलेख" },
  allDeedsSearch: { en: "Search by name or user…", hi: "नाम या उपयोगकर्ता से खोजें…" },
  allDeedsSearchClear: { en: "Clear search", hi: "खोज साफ़ करें" },
  allDeedsTotal: { en: "Total deeds", hi: "कुल विलेख" },
  allDeedsMatches: { en: "Matches", hi: "मिलान" },
  allDeedsFilterType: { en: "Type", hi: "प्रकार" },
  allDeedsFilterAllTypes: { en: "All types", hi: "सभी प्रकार" },
  allDeedsFilterAllStatuses: { en: "All statuses", hi: "सभी स्थितियां" },
  allDeedsFilterAllCreators: { en: "All creators", hi: "सभी निर्माता" },
  allDeedsFilterClear: { en: "Clear filters", hi: "फ़िल्टर साफ़ करें" },
  allDeedsFilterDateFrom: { en: "From date", hi: "दिनांक से" },
  allDeedsFilterDateTo: { en: "To date", hi: "दिनांक तक" },
  deedStatusActive: { en: "Active", hi: "सक्रिय" },
  deedStatusInactive: { en: "Inactive", hi: "निष्क्रिय" },
  deedsAction: { en: "Action", hi: "कार्रवाई" },
  pagePrev: { en: "← Previous", hi: "← पिछला" },
  pageNext: { en: "Next →", hi: "अगला →" },
  pageLabel: { en: "Page", hi: "पृष्ठ" },
  deedsContentLabel: { en: "Deed content", hi: "विलेख सामग्री" },
  deedsSampleNote: {
    en: "Started from your sample draft — replace everything in < > with the real details.",
    hi: "आपके नमूना ड्राफ़्ट से शुरू किया गया है — < > में लिखी हर बात असली जानकारी से बदलें।",
  },
  deedsSampleClear: { en: "Start blank", hi: "खाली से शुरू करें" },
  deedsSave: { en: "Save", hi: "सहेजें" },
  deedsAiHelp: { en: "AI drafting help", hi: "AI से मसौदा सहायता" },
  deedsAiPlaceholder: {
    en: "Describe the parties, property details, and what the deed should say…",
    hi: "पक्षों के नाम, संपत्ति का विवरण, और विलेख में क्या लिखना है — यहाँ बताएं…",
  },
  deedsAiGenerate: { en: "Generate with AI", hi: "AI से बनाएं" },
  deedsAiFix: { en: "Fix / complete with AI", hi: "AI से सुधारें / पूरा करें" },
  deedsAiGenerating: { en: "Working…", hi: "काम हो रहा है…" },
  deedsAiFailed: {
    en: "AI drafting failed — please retry.",
    hi: "AI मसौदा नहीं बन सका — पुनः प्रयास करें।",
  },
  deedsAiPartyHint: {
    en: "Already-added parties' details (name, Aadhaar/PAN) on this deed will be sent to the AI automatically.",
    hi: "इस विलेख में पहले से जुड़े पक्षों का विवरण (नाम, आधार/पेन) अपने आप AI को भेजा जाएगा।",
  },
  deedsBackAll: { en: "← All deeds", hi: "← सभी विलेख" },

  // Party-facing share link + staff version history
  deedsCopyLink: { en: "Copy Share Link", hi: "शेयर लिंक कॉपी करें" },
  deedsLinkCopied: { en: "Link copied!", hi: "लिंक कॉपी हो गया!" },
  deedsLinkCopyFailed: { en: "Couldn't copy the link.", hi: "लिंक कॉपी नहीं हो सका।" },
  deedsHistoryBtn: { en: "History", hi: "इतिहास" },
  deedHistoryTitle: { en: "Version History", hi: "संस्करण इतिहास" },
  deedHistoryLoading: { en: "Loading history…", hi: "इतिहास लोड हो रहा है…" },
  deedHistoryError: { en: "Could not load history.", hi: "इतिहास लोड नहीं हो सका।" },
  deedHistoryEmpty: { en: "No corrections yet.", hi: "अभी तक कोई सुधार नहीं।" },
  deedHistoryVersion: { en: "Version", hi: "संस्करण" },
  deedHistoryClose: { en: "Close", hi: "बंद करें" },

  // Auto-save status (deed editor)
  deedsAutoSaving: { en: "Saving…", hi: "सहेजा जा रहा है…" },
  deedsAutoSaved: { en: "Saved ✓", hi: "सहेज लिया गया ✓" },
  deedsAutoSaveRetrying: {
    en: "Not saved — retrying",
    hi: "सहेजा नहीं गया — पुनः प्रयास जारी",
  },

  // PDF export
  deedsDownloadPdf: { en: "Download PDF", hi: "PDF डाउनलोड करें" },
  deedsPdfFailed: {
    en: "Could not create the PDF — please retry.",
    hi: "PDF नहीं बन सका — पुनः प्रयास करें।",
  },
  /** The tab was open across a deploy, so the part that makes the PDF is no longer on the server. */
  appUpdatedReload: {
    en: "The app was updated while this tab was open. Refresh the page, then make the PDF again.",
    hi: "यह टैब खुला था तभी ऐप का नया संस्करण आ गया। पेज रीफ़्रेश करें, फिर PDF बनाएँ।",
  },
  appUpdatedReloadBtn: { en: "Refresh", hi: "रीफ़्रेश करें" },

  // Property details (structured plot data + auto-generated naksha)
  propDetailHeading: { en: "Property Details", hi: "संपत्ति विवरण" },
  propDetailGenerateBtn: { en: "Generate Naksha", hi: "नक्शा बनाएं" },
  propDetailPlotNo: { en: "Plot No. (optional)", hi: "भूखंड क्रमांक (वैकल्पिक)" },
  propDetailBlock: { en: "Block", hi: "ब्लॉक" },
  propDetailLocation: { en: "Location / full address", hi: "स्थान / पूरा पता" },
  propDetailSellerName: { en: "Seller's name", hi: "विक्रेता का नाम" },
  propDetailBuyerName: { en: "Buyer's name", hi: "क्रेता का नाम" },
  propDetailEwLength: { en: "Length", hi: "लंबाई" },
  propDetailNsLength: { en: "Breadth", hi: "चौड़ाई" },
  propDetailUnit: { en: "Unit", hi: "इकाई" },
  propDetailUnitFt: { en: "ft", hi: "फ़ीट" },
  propDetailUnitM: { en: "m", hi: "मीटर" },
  propDetailComputedArea: { en: "Computed area", hi: "गणना क्षेत्रफल" },
  propDetailStatedArea: {
    en: "Area stated in document (optional)",
    hi: "दस्तावेज़ में लिखा क्षेत्रफल (वैकल्पिक)",
  },
  propDetailAreaUnitSqft: { en: "sq ft", hi: "वर्ग फ़ीट" },
  propDetailAreaUnitSqm: { en: "sq m", hi: "वर्ग मीटर" },
  propDetailMismatchPrefix: { en: "Diff", hi: "अंतर" },
  propDetailMismatchSuffix: {
    en: "% — recheck the measurements",
    hi: "% — माप दोबारा जांचें",
  },
  propDetailBoundaries: { en: "Chauhaddi (boundaries)", hi: "चौहद्दी" },
  propDetailBoundaryNorth: { en: "North", hi: "उत्तर" },
  propDetailBoundarySouth: { en: "South", hi: "दक्षिण" },
  propDetailBoundaryEast: { en: "East", hi: "पूर्व" },
  propDetailBoundaryWest: { en: "West", hi: "पश्चिम" },
  propDetailSave: { en: "Save property details", hi: "संपत्ति विवरण सहेजें" },
  propDetailSaving: { en: "Saving…", hi: "सहेजा जा रहा है…" },
  propDetailSaved: { en: "Saved ✓", hi: "सहेज लिया गया ✓" },
  propDetailSaveFailed: {
    en: "Could not save — please retry.",
    hi: "सहेजा नहीं जा सका — पुनः प्रयास करें।",
  },
  propDetailPreviewHeading: { en: "Naksha preview", hi: "नक्शा पूर्वावलोकन" },
  propDetailPreviewEmpty: {
    en: "Fill in the measurements to see the naksha.",
    hi: "नक्शा देखने के लिए माप भरें।",
  },
  propDetailAutoFilled: {
    en: "Some fields were auto-filled from the deed text — please verify before saving.",
    hi: "कुछ फ़ील्ड विलेख के पाठ से अपने आप भर दिए गए — सहेजने से पहले जांच लें।",
  },
  propDetailExtracting: { en: "Reading the deed with AI…", hi: "AI से विलेख पढ़ा जा रहा है…" },
  propDetailExtractFailed: {
    en: "Could not auto-read the deed — please fill in the fields manually.",
    hi: "विलेख अपने आप नहीं पढ़ा जा सका — कृपया फ़ील्ड मैन्युअल रूप से भरें।",
  },
  propDetailDownloadPdf: { en: "Download Naksha PDF", hi: "नक्शा PDF डाउनलोड करें" },
  propDetailPdfFailed: {
    en: "Could not create the naksha PDF — please retry.",
    hi: "नक्शा PDF नहीं बन सका — पुनः प्रयास करें।",
  },

  // Deed register (create/list deeds; role-scoped)
  drEmpty: { en: "No deeds yet.", hi: "अभी कोई विलेख नहीं।" },
  drError: { en: "Could not load deeds.", hi: "विलेख लोड नहीं हो सके।" },
  drLoading: { en: "Loading deed…", hi: "विलेख लोड हो रहा है…" },
  drSaveFailed: { en: "Could not save — try again.", hi: "सहेजा नहीं जा सका — पुनः प्रयास करें।" },
  drBy: { en: "By", hi: "द्वारा" },

  // Employee profile (self-edit)
  navProfile: { en: "My Profile", hi: "मेरी प्रोफाइल" },
  profileTitle: { en: "My Profile", hi: "मेरी प्रोफाइल" },
  profileFname: { en: "First name", hi: "प्रथम नाम" },
  profileLname: { en: "Last name", hi: "अंतिम नाम" },
  profileEmail: { en: "Email", hi: "ईमेल" },
  profileUsername: { en: "Username (for login)", hi: "यूज़रनेम (लॉगिन के लिए)" },
  profileUsernamePlaceholder: { en: "Choose a username", hi: "यूज़रनेम चुनें" },
  profileUsernameHint: {
    en: "Set a username to log in with it instead of your email.",
    hi: "लॉगिन के लिए यूज़रनेम सेट करें (ईमेल की जगह इस्तेमाल होगा)।",
  },
  profileCurrentPassword: { en: "Current password", hi: "मौजूदा पासवर्ड" },
  profilePassword: { en: "New password", hi: "नया पासवर्ड" },
  profileConfirmPassword: { en: "Confirm new password", hi: "नया पासवर्ड दोबारा दर्ज करें" },
  profilePasswordHint: {
    en: "Leave all three password fields blank to keep your current password.",
    hi: "मौजूदा पासवर्ड रखने के लिए तीनों पासवर्ड फ़ील्ड खाली छोड़ें।",
  },
  profilePasswordMismatch: {
    en: "New password and confirm password do not match.",
    hi: "नया पासवर्ड और दोबारा दर्ज किया पासवर्ड मेल नहीं खाते।",
  },
  profileCurrentPasswordRequired: {
    en: "Enter your current password to set a new one.",
    hi: "नया पासवर्ड सेट करने के लिए मौजूदा पासवर्ड दर्ज करें।",
  },
  profileCurrentPasswordWrong: {
    en: "Current password is incorrect.",
    hi: "मौजूदा पासवर्ड गलत है।",
  },
  profilePhotoChange: { en: "Change photo", hi: "फोटो बदलें" },
  profilePhotoFailed: {
    en: "Could not upload photo — try a smaller image.",
    hi: "फोटो अपलोड नहीं हो सकी — छोटी फ़ाइल आज़माएं।",
  },
  profileSave: { en: "Save changes", hi: "बदलाव सहेजें" },
  profileSaved: { en: "Profile updated.", hi: "प्रोफाइल अपडेट हो गई।" },
  profileSaveFailed: {
    en: "Could not save — email may already be in use.",
    hi: "सहेजा नहीं जा सका — ईमेल पहले से उपयोग में हो सकता है।",
  },
  footAbout: { en: "About", hi: "परिचय" },
  footMpigr: { en: "MPIGR", hi: "एमपीआईजीआर" },
  copyright: { en: "© 2026 · Gwalior, M.P.", hi: "© 2026 · ग्वालियर, म.प्र." },

  // About
  aboutTitle: { en: "About Nagrik Seva Kendra", hi: "नागरिक सेवा केंद्र के बारे में" },
  aboutP1: {
    en: "Nagrik Seva Kendra is a citizen-service portal for official guideline rates and property deed information across Madhya Pradesh.",
    hi: "नागरिक सेवा केंद्र मध्य प्रदेश में सरकारी गाइडलाइन दरों और संपत्ति विलेख जानकारी के लिए एक नागरिक सेवा पोर्टल है।",
  },
  aboutP2: {
    en: "We bring official collector guideline rates and every major deed into one trusted, bilingual place — so property registration is faster and clearer for every citizen.",
    hi: "हम सरकारी कलेक्टर गाइडलाइन दरें और हर प्रमुख विलेख को एक विश्वसनीय, द्विभाषी स्थान पर लाते हैं — ताकि हर नागरिक के लिए संपत्ति पंजीकरण तेज़ और स्पष्ट हो।",
  },
  aboutStat1: { en: "Districts covered", hi: "कवर किए गए जिले" },
  aboutStat2: { en: "Guideline years", hi: "गाइडलाइन वर्ष" },
  aboutStat3: { en: "Citizens served", hi: "सेवित नागरिक" },

  // Onboarding (full-screen, multi-step wizard) — creates the organization directly.
  onboardKicker: { en: "Welcome", hi: "स्वागत है" },
  onboardTitle: { en: "Let's set up your workspace", hi: "आइए आपका वर्कस्पेस सेट करें" },
  onboardSub: {
    en: "A few quick questions and you'll be ready to look up guideline rates, draft deeds, and manage registrations — all in one place.",
    hi: "कुछ त्वरित सवाल और आप गाइडलाइन दरें देखने, विलेख बनाने और पंजीकरण प्रबंधित करने के लिए तैयार होंगे — सब एक ही जगह।",
  },
  onboardBrandQuote: {
    en: "Guideline rates, deeds & e-registry — modernised for the people who use them every day.",
    hi: "गाइडलाइन दरें, विलेख व ई-रजिस्ट्री — हर दिन इस्तेमाल करने वालों के लिए आधुनिक बनाया गया।",
  },
  onboardSubmit: { en: "Create workspace", hi: "वर्कस्पेस बनाएं" },
  onboardHaveAccount: { en: "Already have an account? Sign in", hi: "पहले से खाता है? साइन इन करें" },

  obPerk1: { en: "Instant guideline-rate lookup", hi: "तुरंत गाइडलाइन दर खोज" },
  obPerk2: { en: "Ready-made deed templates", hi: "तैयार विलेख टेम्पलेट" },
  obPerk3: { en: "Team & e-registry in one workspace", hi: "टीम व ई-रजिस्ट्री एक ही वर्कस्पेस में" },

  obStepGetStarted: { en: "Get started", hi: "शुरू करें" },
  obStepAboutYou: { en: "About you", hi: "आपके बारे में" },
  obStepYourGoal: { en: "Your goal", hi: "आपका लक्ष्य" },
  obStepWorkspace: { en: "Workspace", hi: "वर्कस्पेस" },
  obStepAccount: { en: "Account", hi: "खाता" },

  obBack: { en: "Back", hi: "वापस" },
  obContinue: { en: "Continue", hi: "जारी रखें" },
  obSkip: { en: "Skip", hi: "छोड़ें" },

  obRoleTitle: { en: "What best describes your work?", hi: "आपके काम का सबसे सही विवरण क्या है?" },
  obRoleSub: { en: "We'll tailor Registry Saathi around how you use it.", hi: "हम रजिस्ट्री साथी को आपके उपयोग के अनुसार ढालेंगे।" },
  obRoleAgentTitle: { en: "Property / real-estate agent", hi: "प्रॉपर्टी / रियल-एस्टेट एजेंट" },
  obRoleAgentSub: {
    en: "Look up rates and draft sale deeds for clients",
    hi: "क्लाइंट्स के लिए दरें देखें और विक्रय विलेख बनाएं",
  },
  obRoleWriterTitle: { en: "Deed writer / document drafter", hi: "विलेख लेखक / दस्तावेज़ प्रारूपकार" },
  obRoleWriterSub: {
    en: "Draft and manage deed documents day to day",
    hi: "रोज़ाना विलेख दस्तावेज़ तैयार करें और प्रबंधित करें",
  },
  obRoleLegalTitle: { en: "Legal & registration professional", hi: "कानूनी व पंजीकरण पेशेवर" },
  obRoleLegalSub: {
    en: "Advise clients and handle e-registry filings",
    hi: "क्लाइंट्स को सलाह दें और ई-रजिस्ट्री फाइलिंग संभालें",
  },
  obRoleOfficeTitle: { en: "Sub-registry / government office", hi: "उप-पंजीयक / सरकारी कार्यालय" },
  obRoleOfficeSub: {
    en: "Publish guideline rates and manage a team",
    hi: "गाइडलाइन दरें प्रकाशित करें और टीम प्रबंधित करें",
  },

  obGoalTitle: { en: "What do you want to do first?", hi: "आप पहले क्या करना चाहते हैं?" },
  obGoalSub: {
    en: "Pick your main goal — you can do all of it later.",
    hi: "अपना मुख्य लक्ष्य चुनें — बाकी सब आप बाद में कर सकते हैं।",
  },
  obGoalRatesTitle: { en: "Look up guideline rates", hi: "गाइडलाइन दरें देखें" },
  obGoalRatesSub: {
    en: "Search current circle rates by district & year",
    hi: "जिले व वर्ष के अनुसार वर्तमान सर्किल दरें खोजें",
  },
  obGoalDeedsTitle: { en: "Draft & register deeds", hi: "विलेख बनाएं व पंजीकृत करें" },
  obGoalDeedsSub: {
    en: "Create deed drafts from ready templates",
    hi: "तैयार टेम्पलेट से विलेख प्रारूप बनाएं",
  },
  obGoalTeamTitle: { en: "Manage my team of drafters", hi: "अपनी प्रारूपकार टीम प्रबंधित करें" },
  obGoalTeamSub: {
    en: "Invite employees and approve their work",
    hi: "कर्मचारियों को आमंत्रित करें और उनका काम स्वीकृत करें",
  },
  obGoalEregistryTitle: { en: "Explore the e-Registry process", hi: "ई-रजिस्ट्री प्रक्रिया जानें" },
  obGoalEregistrySub: {
    en: "Understand steps & documents for registration",
    hi: "पंजीकरण के चरण व दस्तावेज़ समझें",
  },

  obWorkspaceTitle: { en: "Set up your workspace", hi: "अपना वर्कस्पेस सेट करें" },
  obWorkspaceSub: {
    en: "This creates your organization — you'll be its owner.",
    hi: "इससे आपकी संस्था बनेगी — आप इसके मालिक होंगे।",
  },

  obAccountTitle: { en: "Create your account", hi: "अपना खाता बनाएं" },
  obAccountSub: {
    en: "We'll verify your email so we can secure your workspace.",
    hi: "हम आपके वर्कस्पेस को सुरक्षित करने के लिए आपका ईमेल सत्यापित करेंगे।",
  },
  obVerifiedBadge: { en: "Verified", hi: "सत्यापित" },

  obSuccessTitle: { en: "You're all set", hi: "आप तैयार हैं" },
  obSuccessSubPrefix: { en: "Your workspace", hi: "आपका वर्कस्पेस" },
  obSuccessSubSuffix: {
    en: "is ready. Here's what we've lined up for you.",
    hi: "तैयार है। यहाँ है जो हमने आपके लिए तैयार किया है।",
  },
  obSuccessRoleLabel: { en: "Role", hi: "भूमिका" },
  obSuccessGoalLabel: { en: "First up", hi: "सबसे पहले" },
  obEnterDashboard: { en: "Enter dashboard", hi: "डैशबोर्ड में जाएं" },

  // Login (full-screen)
  loginKicker: { en: "Sign in", hi: "साइन इन" },
  loginTitle: { en: "Welcome back", hi: "वापसी पर स्वागत है" },
  loginSub: {
    en: "Sign in to your workspace to look up guideline rates, draft deeds, and manage registrations.",
    hi: "गाइडलाइन दरें देखने, विलेख बनाने और पंजीकरण प्रबंधित करने के लिए अपने वर्कस्पेस में साइन इन करें।",
  },
  loginBrandQuote: {
    en: "Everything for property registration, in one modern workspace.",
    hi: "संपत्ति पंजीकरण के लिए सब कुछ, एक आधुनिक वर्कस्पेस में।",
  },
  loginPerk1: { en: "Live circle rates by district & year", hi: "जिले व वर्ष के अनुसार लाइव सर्किल दरें" },
  loginPerk2: { en: "Deed templates ready to draft", hi: "विलेख टेम्पलेट बनाने के लिए तैयार" },
  loginPerk3: {
    en: "Team, e-registry & approvals in one place",
    hi: "टीम, ई-रजिस्ट्री व स्वीकृतियाँ एक ही जगह",
  },
  loginForgot: { en: "Forgot?", hi: "भूल गए?" },
  loginKeepSignedIn: { en: "Keep me signed in", hi: "मुझे साइन इन रखें" },
  loginOr: { en: "OR", hi: "या" },
  loginNoAccount: { en: "New to Registry Saathi? Create your workspace", hi: "रजिस्ट्री साथी में नए हैं? अपना वर्कस्पेस बनाएं" },
  loginJoinTeamLink: { en: "Joining a team? Use a join code", hi: "किसी टीम में शामिल हो रहे हैं? जॉइन कोड इस्तेमाल करें" },
  loginForgotTitle: { en: "Reset your password", hi: "अपना पासवर्ड रीसेट करें" },
  loginForgotSub: {
    en: "Enter your email or username and we'll send you a reset link, if an account exists.",
    hi: "अपना ईमेल या यूज़रनेम डालें, अगर खाता मौजूद है तो हम आपको रीसेट लिंक भेज देंगे।",
  },
  loginForgotSubmit: { en: "Send reset link", hi: "रीसेट लिंक भेजें" },
  loginForgotSent: {
    en: "If that account exists, a reset link is on its way — check your email.",
    hi: "अगर वह खाता मौजूद है, तो रीसेट लिंक भेजा जा रहा है — अपना ईमेल देखें।",
  },

  // Dashboard sidebar
  sidebarAllDeeds: { en: "All Deeds", hi: "सभी विलेख" },
  sidebarCreateDeed: { en: "Create New Deed", hi: "नया विलेख बनाएं" },
  sidebarGuideline: { en: "Guideline Rates", hi: "गाइडलाइन दरें" },
  sidebarTeam: { en: "Team", hi: "टीम" },
  sidebarSettings: { en: "Settings", hi: "सेटिंग्स" },
  sidebarLogout: { en: "Logout", hi: "लॉगआउट" },

  // App shell: header + apps launcher + per-app sidebars
  headerAppsLabel: { en: "Apps", hi: "ऐप्स" },
  headerAppsPinned: { en: "Pinned", hi: "पिन किए गए" },
  headerAppsAll: { en: "All apps", hi: "सभी ऐप्स" },
  headerSearchPlaceholder: { en: "Search everywhere…", hi: "हर जगह खोजें…" },
  appEregistryName: { en: "e-Registry", hi: "ई-रजिस्ट्री" },
  appEregistryDesc: { en: "Deeds, guideline rates, team", hi: "विलेख, गाइडलाइन दरें, टीम" },
  appPlatformName: { en: "Registry Saathi Management", hi: "रजिस्ट्री साथी प्रबंधन" },
  appPlatformDesc: { en: "Organizations across the platform", hi: "प्लेटफ़ॉर्म की सभी संस्थाएं" },
  appPropertiesName: { en: "Property Upload", hi: "संपत्ति अपलोड" },
  appPropertiesDesc: { en: "Listings for the public property site", hi: "सार्वजनिक साइट के लिए लिस्टिंग" },
  sidebarPlatformOrganizations: { en: "Organizations", hi: "संस्थाएं" },
  sidebarPropertiesAll: { en: "All Properties", hi: "सभी संपत्तियां" },
  sidebarPropertiesNew: { en: "New Property", hi: "नई संपत्ति" },

  // Platform: organizations list + detail
  platformOrgsTitle: { en: "Organizations", hi: "संस्थाएं" },
  platformOrgsSearchPlaceholder: { en: "Search by name or slug…", hi: "नाम या स्लग से खोजें…" },
  platformColName: { en: "Organization", hi: "संस्था" },
  platformColSlug: { en: "Slug", hi: "स्लग" },
  platformColStatus: { en: "Status", hi: "स्थिति" },
  platformColMembers: { en: "Members", hi: "सदस्य" },
  platformColCreated: { en: "Created", hi: "बनाई गई" },
  platformColActions: { en: "Actions", hi: "कार्रवाई" },
  platformActionView: { en: "View", hi: "देखें" },
  platformActionSuspend: { en: "Suspend", hi: "निलंबित करें" },
  platformActionReactivate: { en: "Reactivate", hi: "पुनः सक्रिय करें" },
  platformActionCancel: { en: "Cancel organization", hi: "संस्था रद्द करें" },
  platformCancelConfirm: {
    en: "Cancel this organization? Every member is signed out immediately. This mirrors self-delete and is not a hard delete — support can restore it.",
    hi: "क्या यह संस्था रद्द करनी है? सभी सदस्य तुरंत लॉग आउट हो जाएंगे। यह हार्ड डिलीट नहीं है — सहायता इसे पुनर्स्थापित कर सकती है।",
  },
  platformLoadMore: { en: "Load more", hi: "और लोड करें" },
  platformEmpty: { en: "No organizations found.", hi: "कोई संस्था नहीं मिली।" },
  platformBackToList: { en: "← Back to organizations", hi: "← संस्थाओं की सूची पर वापस" },
  platformPersonalBadge: { en: "Personal", hi: "व्यक्तिगत" },
  platformJoinCode: { en: "Join code", hi: "जॉइन कोड" },
  platformMembersHeading: { en: "Members", hi: "सदस्य" },
  platformColMemberName: { en: "Name", hi: "नाम" },
  platformColRole: { en: "Role", hi: "भूमिका" },
  platformColMobile: { en: "Mobile", hi: "मोबाइल" },
  platformColEmployeeCode: { en: "Employee code", hi: "कर्मचारी कोड" },

  // Properties (public-site listing upload app)
  propertiesTitle: { en: "Properties", hi: "संपत्तियां" },
  propertiesNewBtn: { en: "New Property", hi: "नई संपत्ति" },
  propertiesColTitle: { en: "Title", hi: "शीर्षक" },
  propertiesColCategory: { en: "Category", hi: "श्रेणी" },
  propertiesColCity: { en: "City", hi: "शहर" },
  propertiesColStatus: { en: "Status", hi: "स्थिति" },
  propertiesColPrice: { en: "Price", hi: "कीमत" },
  propertiesEmpty: { en: "No properties yet.", hi: "अभी तक कोई संपत्ति नहीं।" },
  propertiesActionEdit: { en: "Edit", hi: "संपादित करें" },
  propertiesActionPublish: { en: "Publish", hi: "प्रकाशित करें" },
  propertiesActionArchive: { en: "Archive", hi: "आर्काइव करें" },
  propertiesActionDelete: { en: "Delete permanently", hi: "स्थायी रूप से हटाएं" },
  propertiesDeleteConfirm: {
    en: "Permanently delete this property listing and all its photos? This cannot be undone.",
    hi: "इस संपत्ति लिस्टिंग और उसकी सभी तस्वीरों को स्थायी रूप से हटाएं? यह वापस नहीं किया जा सकता।",
  },
  propertyFormTitleCreate: { en: "New Property", hi: "नई संपत्ति" },
  propertyFormTitleEdit: { en: "Edit Property", hi: "संपत्ति संपादित करें" },
  propertyFormBack: { en: "← Back to properties", hi: "← संपत्तियों की सूची पर वापस" },
  propertyFieldTitle: { en: "Title", hi: "शीर्षक" },
  propertyFieldCategory: { en: "Category", hi: "श्रेणी" },
  propertyFieldDescription: { en: "Description", hi: "विवरण" },
  propertyFieldAddress: { en: "Address", hi: "पता" },
  propertyFieldCity: { en: "City", hi: "शहर" },
  propertyFieldDistrict: { en: "District", hi: "जिला" },
  propertyFieldState: { en: "State", hi: "राज्य" },
  propertyFieldPincode: { en: "Pincode", hi: "पिनकोड" },
  propertyFieldArea: { en: "Area", hi: "क्षेत्रफल" },
  propertyFieldAreaUnit: { en: "Area unit (e.g. sqft, acre)", hi: "क्षेत्रफल इकाई (जैसे sqft, acre)" },
  propertyFieldPrice: { en: "Price", hi: "कीमत" },
  propertyFieldPriceLabel: { en: "Price label (e.g. \"On request\")", hi: "कीमत लेबल (जैसे \"मांगने पर\")" },
  propertyFieldContactName: { en: "Contact name", hi: "संपर्क नाम" },
  propertyFieldContactPhone: { en: "Contact phone", hi: "संपर्क फ़ोन" },
  propertyFormSave: { en: "Save", hi: "सहेजें" },
  propertyFormSaving: { en: "Saving…", hi: "सहेजा जा रहा है…" },
  propertyCategoryPlot: { en: "Plot", hi: "प्लॉट" },
  propertyCategoryVilla: { en: "Villa", hi: "विला" },
  propertyCategoryFlat: { en: "Flat", hi: "फ्लैट" },
  propertyCategoryAgriLand: { en: "Agricultural Land", hi: "कृषि भूमि" },
  propertyImagesHeading: { en: "Photos", hi: "तस्वीरें" },
  propertyImagesAdd: { en: "Add photos", hi: "तस्वीरें जोड़ें" },
  propertyImagesUploading: { en: "Uploading…", hi: "अपलोड हो रहा है…" },
  propertyImagesHint: {
    en: "Save the property first, then add photos.",
    hi: "पहले संपत्ति सहेजें, फिर तस्वीरें जोड़ें।",
  },

  // Settings
  settingsTitle: { en: "Settings", hi: "सेटिंग्स" },
  settingsWorkspaceSection: { en: "Workspace", hi: "वर्कस्पेस" },
  settingsDangerZone: { en: "Danger zone", hi: "जोखिम क्षेत्र" },
  settingsDeleteOrg: { en: "Delete organisation", hi: "संस्था हटाएं" },
  settingsCancel: { en: "Cancel", hi: "रद्द करें" },
  deleteOrgWarning: {
    en: "Deletes this organisation and immediately signs out and blocks every member from logging in. This cannot be undone from here — contact support if it was a mistake.",
    hi: "इससे यह संस्था हट जाएगी और सभी सदस्य तुरंत लॉग आउट होकर लॉगिन नहीं कर पाएंगे। यह यहां से वापस नहीं किया जा सकता — गलती होने पर सहायता से संपर्क करें।",
  },
  deleteOrgConfirmTitle: { en: "Delete this organisation?", hi: "क्या यह संस्था हटानी है?" },
  deleteOrgConfirmPrompt: { en: "Type the organisation name to confirm:", hi: "पुष्टि के लिए संस्था का नाम लिखें:" },

  // WhatsApp Requests pages (i18n/waStrings.ts)
  ...waStrings,
  // My Tasks page (i18n/taskStrings.ts)
  ...taskStrings,
  sidebarTasks: { en: "My Tasks", hi: "मेरे काम" },
  // Attendance page (i18n/attendanceStrings.ts)
  ...attendanceStrings,
  // Registry date + geo-tag (i18n/registryStrings.ts)
  ...registryStrings,
  // Calls & follow-ups (i18n/callStrings.ts)
  ...callStrings,
  // WhatsApp chats (i18n/chatStrings.ts)
  ...chatStrings,
  // AI draft (i18n/aiStrings.ts)
  ...aiStrings,
  // Colony deeds (i18n/colonyStrings.ts)
  ...colonyStrings,
  // Home + global search (i18n/homeStrings.ts)
  ...homeStrings,
  sidebarAttendance: { en: "Attendance", hi: "हाज़िरी" },
} as const;

export type StringKey = keyof typeof strings;

export function translate(key: StringKey, lang: Language): string {
  return strings[key][lang];
}
