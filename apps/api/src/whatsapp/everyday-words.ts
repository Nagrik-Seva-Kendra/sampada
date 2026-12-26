/**
 * Everyday words a customer writes around a place ("मुझे सुदामापुरी में प्लॉट की
 * रजिस्ट्री करवानी है, कितना खर्च आएगा"): never the place itself, so they are not
 * looked up in the guideline table ("करवानी" sounds like "क्राउन" there). A few are
 * also names -- Pati, Diya, Mera are villages, "अपना नगर" and "Bank colony" exist --
 * so guideline-chat.ts still takes one right before a place word, and as the whole
 * answer to "which place?".
 */
const LIST = `
kar karna karni karne krna krni krne karo kro karu karun karke karta karti karte karen kare karenge karega karegi kariye karie kiya kiye ki
karwa karva karwana karwani karwane karvana karvani karvane krwana krwani krwane krvana krvani karwao karvao karwaye karwayi karwate
kara karana karani karane krana krani krane karao karaye karate
करना करनी करने करो करूँ करूं करके करता करती करते करें करे करेंगे करेगा करेगी करिए करिये कीजिए कीजिये किया किये किए कर
करवा करवाना करवानी करवाने करवाओ करवाएं करवाएँ करवाये करवाए करवाया करवाई करवाते कराना करानी कराने करा कराओ कराएं कराये कराया कराई
bana banana banani banane banao banaye banate banta banti bante banega banegi banenge banna banni bani bane banwa banva banwana banwani banwane banvana banvani banvane banwao banwaye
बना बनाना बनानी बनाने बनाओ बनाएं बनाये बनाते बनता बनती बनते बनेगा बनेगी बनेंगे बनना बननी बनी बने बनवा बनवाना बनवानी बनवाने बनवाओ बनवाएं बनवाये
lag laga lagi lage lagna lagta lagti lagte lagega lagegi lagenge lgega lgegi lgta lgti lagana lagen
लग लगा लगी लगे लगना लगता लगती लगते लगेगा लगेगी लगेंगे लगाना लगें
aana ana aani aane aata aati aate aaya aayi aaye aya aye aayega aayegi aayenge ayega ayegi ayenge aega aegi aaega aaegi aaenge aayga ayga
आना आनी आने आता आती आते आया आयी आई आये आए आएगा आएगी आएंगे आयेगा आयेगी आयेंगे आयगा
ho hona honi hone hota hoti hote hoga hogi honge hua hui hue hun hu hoon gaya
हो होना होनी होने होता होती होते होगा होगी होंगे हुआ हुई हुए हूँ हूं
de dena deni dene dega degi denge deta deti dete diya diye dijiye dijie dedo dunga dungi doon
दे देना देनी देने देगा देगी देंगे देता देती देते दिया दिये दिए दीजिए दीजिये दें दूँगा दूंगा दूँ
le lena leni lene lega legi lenge leta leti lete liya liye lijiye lu lun loon lo lunga lungi li
ले लेना लेनी लेने लेगा लेगी लेंगे लेता लेती लेते लिया लिये लिए लीजिए लीजिये लूँ लूं लूँगा लूंगा लो ली
ja jana jani jata jati jate jaye jaega jaegi jayega jayegi jayenge gayi gaye gya gyi
जा जाना जानी जाता जाती जाते जाए जाये जाएगा जाएगी जायेगा जायेगी गया गयी गई गए गये
chahiye chaiye chahie chaahiye chahta chahti chahte chahe chah chayie chaye
चाहिए चाहिये चाहता चाहती चाहते चाहे चाह
bata batana batane batao bataye bataiye bataie bataen batayen batadijiye btao btaiye btaye batae bol bolo boliye kaho kahiye
बता बताना बताने बताओ बताये बताए बताएं बताएँ बताइए बताइये बताऊ बोलो बोलिए कहिए
puch puchh puchna puchhna puchni poochna poochhna pucha janna jaanna jaankari jankari samajh samjhao samjhaye pata
पूछ पूछना पूछनी जानना जानकारी समझ समझाओ समझाइए पता
kharid kharidna kharidni kharidne kharida kharidi kharide khareed khareedna khareedni khareeda khareedi bech becha bechi beche bechna bechni bechne buy buying purchase sell selling buyer seller
खरीद ख़रीद खरीदना ख़रीदना खरीदनी ख़रीदनी खरीदने ख़रीदने खरीदा खरीदी खरीदे बेच बेचना बेचनी बेचने बेचा बेची बेचे
mila mili milna milega milegi milenge padega padegi padta padti pdega pdegi padhega padhegi raha rahi rahe rha rhi rhe rahna rahta rahte sakta sakti sakte skta skte dekh dekho dekhna dekhiye dikhao rakh rakhna rakhni rakhne nikal nikalna nikalni nikalo nikalwana
मिला मिली मिलना मिलेगा मिलेगी पड़ेगा पड़ेगी पड़ता पड़ती पड़े रहा रही रहे रहना रहता सकता सकती सकते देख देखो देखना देखिए दिखाओ रख रखना रखनी निकाल निकालना निकालनी निकालो
bhej bhejo bhejna bhejni bheju bhejiye bheje bheja dila dilana dilwana
भेज भेजो भेजना भेजनी भेजें भेजिए भेजा दिला दिलाना दिलवाना
mera meri mere mereko merko mujhe mujhko mujhse mjhe hame hamko humko hamein hum ham hamara hamari hamare humara humari humare apna apni apne aap aapka aapki aapke aapko ap apka apko tum tumhara
मेरा मेरी मेरे मुझे मुझको मुझसे मैं मैंने हमें हमको हम हमने हमारा हमारी हमारे अपना अपनी अपने आप आपका आपकी आपके आपको
iska iski iske isko isme ise is uska uski uske usko usme use us unka unki unke unko inka inki inke inko ye yeh yah vo wo woh wah voh kis kiska kiski kiske kisko kisi koi kuch kuchh sab sabhi sabka saare sara saara jo jis jiska jiski jiske aisa aise aisi waisa jaise jaisa
इसका इसकी इसके इसको इसमें इसे इस उसका उसकी उसके उसको उसमें उसे उस उनका उनकी उनके उनको इनका इनकी इनके इनको ये यह वो वह किस किसका किसकी किसके किसको किसी कोई कुछ सब सभी सारा सारे जो जिस जिसका जिसकी जिसके ऐसा ऐसे ऐसी जैसे जैसा
ko ne se tak bhi hi to toh tha thi the hain hn hai abhi ab phir fir agar yadi lekin magar kyonki kyuki ek sirf keval only bhai bhaiya bhaiyya sir sirji madam mam maam sahab saheb sahib bhaisahab ji
को ने से तक भी ही तो था थी थे हैं अभी अब फिर अगर यदि लेकिन मगर क्योंकि एक सिर्फ सिर्फ़ केवल भाई भैया भइया सर मैडम साहब साहेब जी
sarkari sarkaari circle collector kalektor current latest aaj kal naya nayi purana purani sahi theekthak
सरकारी सर्किल सर्कल कलेक्टर आज कल नया नयी नई पुराना पुरानी सही
namaste namaskar pranam hello hey please plz pls kripya kripaya dhanyavad dhanyawad thanks thank ok okay thik theek accha acha achha
नमस्ते नमस्कार प्रणाम हेलो हैलो कृपया धन्यवाद ठीक अच्छा
kya kyaa kaise kese kaisa kaisi kab kyu kyun kyon kaun kon kaunsa kaunsi konsa konsi kahan kaha kidhar kitna kitni kitne kitana
क्या कैसे कैसा कैसी कब क्यों क्यूँ कौन कौनसा कौनसी कहाँ कहां किधर कितना कितनी कितने
how much what which when where why are am be will would can could should do does did a an i we you me my our your it its this that there for from with want need give tell know about any if on at by as no yes
total kul estimate approx approximate andaza andaaz andaj lagbhag around calculate calculation calculator amount rashi rakam charge charges expense expenses paisa paise paisaa rupya rupaya rupees rupee sasta mahanga free
टोटल कुल अनुमान अंदाज़ा अंदाजा अंदाज़ लगभग क़रीब करीब हिसाब कैलकुलेटर कैलकुलेशन राशि रकम चार्ज चार्जेस पैसा पैसे पैसों रुपया सस्ता महंगा महँगा
kharch kharcha kharche kharchaa kharch-a tax duty stamp fee fees sauda saude deal
खर्च खर्चा खर्चे ख़र्च ख़र्चा टैक्स ड्यूटी शुल्क सौदा सौदे डील
registry registri ragistry rajistri rjstri registration register document documents deed kagaj kagaz kagajat papers paper kaam kam process
रजिस्ट्री रजिस्टरी रजिस्ट्रेशन रजिस्टर्ड दस्तावेज दस्तावेज़ डीड विलेख कागज कागज़ काग़ज़ कागजात कागज़ात काम प्रक्रिया
naam nam transfer mahila purush male female lady ladies joint sanyukt dono donon akele
नाम ट्रांसफर ट्रांसफ़र महिला पुरुष संयुक्त दोनों अकेले
beta bete beti betey bacche bachche pita papa mummy mammi maa bahan behan bhen patni pati biwi wife husband son daughter father mother brother sister family parivar
bahu bahoo damad damaad bhabhi bhabi mausi bhatije bhatiji bhanje bhanji sasur saas jija jeth nanad pote poti natin cousin nephew niece friend rishtedar
बेटा बेटे बेटी बच्चे पिता पिताजी पापा मम्मी माँ मां बहन पत्नी पति बीवी परिवार
बहू बहु दामाद भाभी मौसी भतीजे भतीजी भांजे भांजी ससुर सास जीजा जेठ ननद पोते पोती नातिन रिश्तेदार
property properties sampatti jaydad jaidad house home land plots flats makaan makano residential commercial industrial agriculture agricultural awasiy awasiya aawasiya vyavsayik vyavasayik
प्रॉपर्टी प्रोपर्टी संपत्ति सम्पत्ति जायदाद प्लाट भूखंड भूखण्ड फ्लैट फ़्लैट आवासीय व्यावसायिक व्यवसायिक औद्योगिक कमर्शियल
kheti khet krishi bhumi zamin jamin zameen jameen khasra
खेती खेत कृषि भूमि खसरा ज़मीन जमीन
bhk bedroom room rooms kamra kamre kamare floor floors flor manzil manjil manzila manjila lift parking lambai chaudai lamba chauda size naap nap
कमरा कमरे मंज़िल मंजिल मंज़िला मंजिला लिफ्ट लिफ़्ट पार्किंग लंबाई लम्बाई चौड़ाई लंबा चौड़ा साइज नाप
upar uper neeche niche nichey pakka pakki kaccha kachha kachcha kacha
ऊपर नीचे पक्का पक्की कच्चा कच्ची
loan bank emi rent kiraya kiraye kiraaya lease agreement
लोन बैंक किराया किराये किराए लीज एग्रीमेंट
time samay taim aaj jaldi saal sal varsh year years month months mahina mahine
टाइम समय आज जल्दी साल वर्ष महीना महीने माह
mp madhya pradesh madhyapradesh एमपी मध्य प्रदेश मध्यप्रदेश
bare baare baarey ke
लोकेशन बारे बावत बाबत
haan han haa hmm hm ना हाँ हां
`;
const EVERYDAY: ReadonlySet<string> = new Set(LIST.normalize("NFC").split(/\s+/).filter(Boolean));
export const isEveryday = (word: string): boolean => EVERYDAY.has(word.toLowerCase().normalize("NFC"));

/** Everyday words that are the name itself right before a place word: "अपना नगर", "Bank colony", "AB road", "माँ विहार", "Krishi colony". */
const NAMES = new Set(
  "apna अपना bank बैंक sahab साहब maa माँ मां rashi राशि mp एमपी ab sakti sanyukt संयुक्त land krishi कृषि bhumi भूमि jani जानी pranam प्रणाम bhaiya भैया patni pati sara सारा house home industrial banti kahan free my"
    .normalize("NFC")
    .split(" "),
);
export const canBeName = (word: string): boolean => NAMES.has(word.toLowerCase().normalize("NFC"));
