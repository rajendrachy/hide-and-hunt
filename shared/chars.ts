export type Look = { skin: number; hair: number; top: number; pants: number; accent: number };
export type Char = { id: string; name: string; role: string; color: number; ability: string; info: string; bio: string; pitch: number; rate: number; female?: boolean; look: Look };
export const CHARS: Char[] = [
  { id: 'runner', name: 'Mira', role: 'Runner', color: 0xe0a458, ability: 'Speed Up', info: 'Run fast without getting tired for 4s', bio: 'Courier who knows every shortcut.', pitch: 1.3, rate: 1.15, female: true, look: { skin: 0xc98e6b, hair: 0x2a1610, top: 0xc4642f, pants: 0x2b3147, accent: 0xf2d29b } },
  { id: 'mechanic', name: 'Dev', role: 'Mechanic', color: 0x5aa9e6, ability: 'Fast Repair', info: 'Double repair speed for 8s', bio: 'Fixes anything, fears the dark.', pitch: 0.95, rate: 1, look: { skin: 0xa86f4c, hair: 0x14100e, top: 0x2f6f9f, pants: 0x3a3a3f, accent: 0xf0c040 } },
  { id: 'medic', name: 'Sana', role: 'Medic', color: 0x7ddf8a, ability: 'Fast Rescue', info: 'Double rescue speed for 10s', bio: 'Night nurse. Never leaves a friend.', pitch: 1.1, rate: 0.95, female: true, look: { skin: 0xe0b594, hair: 0x5a2d18, top: 0xd8e2dc, pants: 0x2f6b4f, accent: 0xd63b3b } },
  { id: 'ghost', name: 'Kiran', role: 'Ghost', color: 0xc9b6ff, ability: 'Silent Walk', info: 'Make no noise for 8s', bio: 'Quiet student who sees too much.', pitch: 1.0, rate: 0.85, look: { skin: 0xd3a27e, hair: 0x6e6a86, top: 0x4b3f73, pants: 0x1f1b2e, accent: 0xc9b6ff } },
];
export const SURVIVAL_CHARS: Char[] = [
  { id: 'forager', name: 'Nima', role: 'Forager', color: 0x9cae55, ability: 'Bountiful Harvest', info: 'Your next resource pickup gives one extra unit', bio: 'Knows which plants and trails can keep a camp alive.', pitch: 1.15, rate: 1.02, female: true, look: { skin: 0xc98e6b, hair: 0x38251a, top: 0x627d42, pants: 0x343d2c, accent: 0xd7b76d } },
  { id: 'tracker', name: 'Ravi', role: 'Tracker', color: 0x72a0b7, ability: 'Quick Hunt', info: 'Hunt wildlife twice as fast for 10s', bio: 'Reads broken branches and fresh tracks through the woods.', pitch: 0.98, rate: 0.96, look: { skin: 0xa86f4c, hair: 0x171312, top: 0x46647d, pants: 0x29323e, accent: 0xc58b57 } },
  { id: 'builder', name: 'Toma', role: 'Builder', color: 0xe3aa55, ability: 'Efficient Build', info: 'Your next structure costs 2 fewer wood', bio: 'Turns salvaged timber into sturdy shelter and useful tools.', pitch: 0.92, rate: 0.94, look: { skin: 0xe0b594, hair: 0x322316, top: 0x8e673a, pants: 0x3a3025, accent: 0xe9ba56 } },
  { id: 'field_medic', name: 'Lira', role: 'Field Medic', color: 0x69c4a4, ability: 'Camp Care', info: 'Heal yourself and nearby teammates by 30 HP', bio: 'Keeps the group moving with calm hands and a packed medkit.', pitch: 1.12, rate: 0.98, female: true, look: { skin: 0xe0b594, hair: 0x4b2920, top: 0x38766d, pants: 0x2f4d47, accent: 0xf0d08a } },
];
export type Hunter = { id: string; name: string; ability: string; info: string; bio: string; pitch: number; rate: number; coat: number; face: number; eyes: number };
export const HUNTERS: Hunter[] = [
  { id: 'warden', name: 'The Warden', ability: 'Find Players', info: 'Show active players for 3s', bio: 'A jailer in a cracked iron mask.', pitch: 0.3, rate: 0.8, coat: 0x34343c, face: 0x8c8f96, eyes: 0xff2030 },
  { id: 'scarecrow', name: 'The Scarecrow', ability: 'Find Players', info: 'Show active players for 3s', bio: 'Stitched sackcloth that walks at night.', pitch: 0.6, rate: 0.7, coat: 0x4d3a22, face: 0xb59a66, eyes: 0xffa020 },
  { id: 'hollow', name: 'The Hollow', ability: 'Find Players', info: 'Show active players for 3s', bio: 'A horned shadow with no face.', pitch: 0.1, rate: 0.75, coat: 0x16121f, face: 0x07060a, eyes: 0x66e0ff },
];
export type Lang = 'en' | 'hi' | 'ne';
export type ThreatBark = 'taunt' | 'hurt' | 'defeated';
export const THREAT_BARKS_BY_LANG: Record<Lang, Record<ThreatBark, string>> = {
  en: {
    taunt: "You can't get away!",
    hurt: "You'll have to do better than that!",
    defeated: "You got me... this time.",
  },
  hi: {
    taunt: 'आज बचकर नहीं जाओगे!',
    hurt: 'इससे मुझे हरा नहीं पाओगे!',
    defeated: 'आज तुम जीत गए।',
  },
  ne: {
    taunt: 'आज तिमी उम्कन पाउँदैनौ!',
    hurt: 'यतिले मलाई हराउन सक्दैनौ!',
    defeated: 'आज तिमीले जित्यौ।',
  },
};
export const LANGS: { id: Lang; label: string; locale: string }[] = [
  { id: 'en', label: 'English', locale: 'en-US' },
  { id: 'hi', label: 'हिन्दी (Hindi)', locale: 'hi-IN' },
  { id: 'ne', label: 'नेपाली (Nepali)', locale: 'ne-NP' },
];
export const LINES = {
  hello: 'Stay together.', go: 'Run! Hide, now!', survivalGo: 'Gather supplies and defend your camp!', help: 'Help me! Please!', key: 'I found a key!', gen: 'Generator is running!',
  rescue: 'I have got you. Get up!', thanks: 'Thank you!', trap: 'Ah! My leg! It is a trap!', open: 'The exit is open! Go!', escape: 'I made it out!',
  here: 'Over here!', danger: 'The hunter is close!', hide: 'Quick, hide!',
  hunt: 'I can hear you breathing.', caught: 'There you are.', search: 'Come out, little one.',
};
export type LineId = keyof typeof LINES;
export const LINES_BY_LANG: Record<Lang, Record<LineId, string>> = {
  en: LINES,
  hi: {
    hello: 'सब साथ रहो।',
    go: 'भागो! जल्दी छिप जाओ!',
    survivalGo: 'सामान इकट्ठा करो और अपने शिविर की रक्षा करो!',
    help: 'बचाओ! कृपया मेरी मदद करो!',
    key: 'मुझे एक चाबी मिल गई!',
    gen: 'जनरेटर चालू हो गया!',
    rescue: 'मैंने तुम्हें बचा लिया। उठो!',
    thanks: 'धन्यवाद!',
    trap: 'आह! मेरा पैर! यह जाल है!',
    open: 'बाहर निकलने का दरवाज़ा खुल गया! भागो!',
    escape: 'मैं बाहर निकल गया!',
    here: 'इधर आओ!',
    danger: 'शिकारी बहुत पास है!',
    hide: 'जल्दी छिप जाओ!',
    hunt: 'मैं तुम्हारी साँसें सुन सकता हूँ।',
    caught: 'मिल गए तुम।',
    search: 'बाहर निकलो, कहाँ छिपे हो?',
  },
  ne: {
    hello: 'सबै सँगै बसौँ।',
    go: 'भाग! छिटो लुक!',
    survivalGo: 'सामग्री जुटाऊ र आफ्नो शिविरको रक्षा गर!',
    help: 'बचाऊ! कृपया मलाई मद्दत गर!',
    key: 'मैले एउटा साँचो भेट्टाएँ!',
    gen: 'जेनेरेटर चालू भयो!',
    rescue: 'मैले तिमीलाई बचाएँ। उठ!',
    thanks: 'धन्यवाद!',
    trap: 'आया! मेरो खुट्टा! पासो रहेछ!',
    open: 'बाहिर निस्कने ढोका खुल्यो! भाग!',
    escape: 'म बाहिर निस्किएँ!',
    here: 'यता आऊ!',
    danger: 'शिकारी नजिकै छ!',
    hide: 'छिटो लुक!',
    hunt: 'म तिम्रो सास सुन्न सक्छु।',
    caught: 'यहाँ रहेछौ नि।',
    search: 'बाहिर आऊ, कता लुक्यौ?',
  },
};
export const charIntro = (role: 'survivor' | 'hunter', id: string, lang: Lang): string => {
  const c = [...CHARS, ...SURVIVAL_CHARS].find(x => x.id === id);
  const h = HUNTERS.find(x => x.id === id);
  if (role === 'hunter' && h) {
    if (lang === 'hi') {
      const names: Record<string, string> = { warden: 'मैं द वॉर्डन हूँ।', scarecrow: 'मैं द स्केयरक्रो हूँ।', hollow: 'मैं द हॉलो हूँ।' };
      return names[h.id] ?? `मैं ${h.name} हूँ।`;
    }
    if (lang === 'ne') {
      const names: Record<string, string> = { warden: 'म द वार्डन हुँ।', scarecrow: 'म द स्केयरक्रो हुँ।', hollow: 'म द हलो हुँ।' };
      return names[h.id] ?? `म ${h.name} हुँ।`;
    }
    return `I am ${h.name}.`;
  }
  if (c) {
    if (lang === 'hi') {
      const bios: Record<string, string> = {
        runner: 'मैं मीरा हूँ। मुझे हर शॉर्टकट पता है।',
        mechanic: 'मैं देव हूँ। मैं कुछ भी ठीक कर सकता हूँ।',
        medic: 'मैं सना हूँ। मैं किसी दोस्त को अकेला नहीं छोड़ती।',
        ghost: 'मैं किरण हूँ। मैं बिना आवाज़ के चलता हूँ।',
        forager: 'मैं नीमा हूँ। मुझे जंगल के खाने योग्य पौधे पता हैं।',
        tracker: 'मैं रवि हूँ। मैं जानवरों के निशान पढ़ता हूँ।',
        builder: 'मैं तोमा हूँ। मैं मजबूत आश्रय बनाता हूँ।',
        field_medic: 'मैं लीरा हूँ। मैं घायल साथियों का उपचार करती हूँ।',
      };
      return bios[c.id] ?? `मैं ${c.name} हूँ।`;
    }
    if (lang === 'ne') {
      const bios: Record<string, string> = {
        runner: 'म मीरा हुँ। मलाई हरेक छोटो बाटो थाहा छ।',
        mechanic: 'म देव हुँ। म जे पनि मर्मत गर्न सक्छु।',
        medic: 'म सना हुँ। म साथीलाई कहिल्यै एक्लै छोड्दिनँ।',
        ghost: 'म किरण हुँ। म आवाज नगरी हिँड्छु।',
        forager: 'म नीमा हुँ। मलाई जङ्गलका खान मिल्ने बिरुवाहरू थाहा छ।',
        tracker: 'म रवि हुँ। म जनावरका पाइला पढ्छु।',
        builder: 'म तोमा हुँ। म बलियो आश्रय बनाउँछु।',
        field_medic: 'म लिरा हुँ। म घाइते साथीहरूको उपचार गर्छु।',
      };
      return bios[c.id] ?? `म ${c.name} हुँ।`;
    }
    return `I am ${c.name}. ${c.bio}`;
  }
  return '';
};
export const charRoleTask = (charId: string): string => {
  if (charId === 'runner') return 'Scout keys & ring bells to distract the hunter';
  if (charId === 'mechanic') return 'Repair generators quickly with Fast Repair';
  if (charId === 'medic') return 'Grab protection gear & rescue teammates';
  if (charId === 'ghost') return 'Sneak inside quietly & collect keys';
  return 'Complete tasks & escape outside';
};

export const progressLine = (pct: number, nextTask: string, lang: Lang): string => {
  if (pct >= 100) {
    if (lang === 'hi') return '100 प्रतिशत काम पूरा हो गया! अब घर से बाहर निकलकर जीतें!';
    if (lang === 'ne') return '100 प्रतिशत काम पूरा भयो! अब घरबाहिर निस्केर जित्नुहोस्!';
    return '100 percent work completed! Go outside the house to win!';
  }
  if (lang === 'hi') return `${pct} प्रतिशत काम पूरा हो गया! अगला काम: ${nextTask}`;
  if (lang === 'ne') return `${pct} प्रतिशत काम पूरा भयो! अर्को काम: ${nextTask}`;
  return `${pct} percent work completed! Next task: ${nextTask}`;
};

export const promptLine = (prompt: string, lang: Lang): string => {
  if (!prompt || lang === 'en') return prompt;
  if (prompt.startsWith('Hold to rescue ')) {
    const name = prompt.slice('Hold to rescue '.length);
    return lang === 'hi' ? `${name} को बचाने के लिए यूज़ दबाए रखें` : `${name} लाई बचाउन युज थिचिराख्नुहोस्`;
  }
  const hi: Record<string, string> = {
    'Hold to repair': 'जनरेटर ठीक करने के लिए यूज़ दबाए रखें',
    'Hold to unlock Fuse Box': 'फ्यूज़ बॉक्स खोलने के लिए यूज़ दबाए रखें',
    'Hold to destroy Hunter Totem': 'हंटर टोटम नष्ट करने के लिए यूज़ दबाए रखें',
    'Grab Secret Evidence': 'सीक्रेट सबूत उठाएँ',
    'Ring bell (distract hunter)': 'हंटर को भटकाने के लिए घंटी बजाएँ',
    'Grab Wooden Stick (Defense)': 'लकड़ी की छड़ी उठाएँ',
    'Grab Shield Charm (Defense)': 'सुरक्षा शील्ड उठाएँ',
    'Take key': 'चाबी उठाएँ',
    'Hide': 'अलमारी में छिपें',
    'Leave hiding place': 'बाहर निकलें',
  };
  const ne: Record<string, string> = {
    'Hold to repair': 'जेनेरेटर मर्मत गर्न युज थिचिराख्नुहोस्',
    'Hold to unlock Fuse Box': 'फ्युज बक्स खोल्न युज थिचिराख्नुहोस्',
    'Hold to destroy Hunter Totem': 'हन्टर टोटम नष्ट गर्न युज थिचिराख्नुहोस्',
    'Grab Secret Evidence': 'गोप्य प्रमाण उठाउनुहोस्',
    'Ring bell (distract hunter)': 'हन्टरलाई भड्काउन घण्टी बजाउनुहोस्',
    'Grab Wooden Stick (Defense)': 'काठको लट्ठी उठाउनुहोस्',
    'Grab Shield Charm (Defense)': 'सुरक्षा शिल्ड उठाउनुहोस्',
    'Take key': 'साँचो उठाउनुहोस्',
    'Hide': 'दराजमा लुक्नुहोस्',
    'Leave hiding place': 'बाहिर निस्कनुहोस्',
  };
  return (lang === 'hi' ? hi[prompt] : ne[prompt]) ?? prompt;
};

export const safeToLeaveLine = (lang: Lang): string => {
  if (lang === 'hi') return 'शिकारी दूर चला गया है, अब बाहर निकल जाओ!';
  if (lang === 'ne') return 'शिकारी टाढा गयो, अब बाहिर निस्क!';
  return 'The hunter is far away now! Come out!';
};

export const hunterSpotRoastLine = (name: string, lang: Lang, idx = 0): string => {
  const who = name || 'Player';
  const lines: Record<Lang, string[]> = {
    en: [
      `Oye ${who}, why are you running like you forgot the stove on?`,
      `Stop right there ${who}! Your hiding spot was zero out of ten!`,
      `Gotcha ${who}! Did you really think I wouldn't spot you?`,
      `Hey ${who}, slow down! I just want to say hello!`,
      `Run ${who} run, cardio is good for you!`,
      `Excuse me ${who}, did you drop your brain behind that wall?`,
      `Haha ${who}, even my grandma hides better than you!`,
      `Wait up ${who}, you forgot to pay rent for hiding in my house!`,
    ],
    hi: [
      `अरे ${who}, चप्पल पहन के भाग रहा है क्या? रुक जा!`,
      `ओए ${who}, ये कैसी छुपने की जगह है? सीधा दिख रहा है तू!`,
      `पकड़ा गया ${who}! अब तेरा गेम बजने वाला है!`,
      `भाग ${who} भाग, कम से कम चाय तो पी के जा!`,
      `अबे ${who}, इतना धीरे भागेगा तो पकड़ा ही जाएगा!`,
      `सुन ${who}, मेरे घर में छुपने का किराया कौन देगा?`,
      `हाहा ${who}, आँखें बंद करने से तू गायब नहीं हो जाता!`,
      `रुक जा ${who}, सिर्फ़ एक सेल्फ़ी लेनी है तेरे साथ!`,
    ],
    ne: [
      `ओए ${who}, चप्पल लगाएर भागेको हो र? पख त!`,
      `ए ${who}, यस्तो लुक्ने ठाउँ पनि हुन्छ र? सिधै देखियो नि!`,
      `भेटियो ${who}! अब तिम्रो खेल खतम!`,
      `भाग ${who} भाग, चिया त खाएर जाऊ!`,
      `ओए ${who}, यति बिस्तारै भागेर कहाँ पुग्छौ?`,
      `सुन ${who}, मेरो घरमा लुकेको भाडा कसले तिर्छ?`,
      `हाहा ${who}, आँखा चिम्लिँदैमा तिमी अदृश्य हुँदैनौ!`,
      `पख ${who}, तिम्रो साथ एउटा सेल्फी खिच्नु छ!`,
    ],
  };
  const pool = lines[lang] ?? lines.en;
  return pool[Math.abs(idx) % pool.length];
};

export const survivorRoastReplyLine = (hunterName: string, lang: Lang, idx = 0): string => {
  const h = hunterName || 'Hunter';
  const lines: Record<Lang, string[]> = {
    en: [
      `Hey ${h}, catch me if you can, slowpoke!`,
      `Nice try ${h}, I'm faster than your Wi-Fi!`,
      `Sorry ${h}, no time to chat, I've got keys to steal!`,
      `Oops ${h}, you saw nothing! Bye-bye!`,
      `Come get me ${h}, my cardio is unmatched!`,
      `Keep dreaming ${h}, you'll need rocket boots for this!`,
    ],
    hi: [
      `अरे ${h}, पहले मुझे पकड़ के तो दिखा, कछुए!`,
      `हट ${h}, तेरी स्पीड से तेज़ तो मेरी चप्पल चलती है!`,
      `बाय-बाय ${h}, आज तो मैं तेरे हाथ नहीं आने वाला!`,
      `सॉरी ${h}, अभी टाइम नहीं है, चाबी ढूंढनी है!`,
      `आजा ${h}, दम है तो रेस लगा ले!`,
      `सपने देख ${h}, मैं हवा से भी तेज़ भागता हूँ!`,
    ],
    ne: [
      `ओए ${h}, पहिला मलाई समातेर त देखाऊ, कछुवा!`,
      `हट ${h}, तिम्रो भन्दा छिटो त मेरो चप्पल चल्छ!`,
      `बाइ-बाइ ${h}, आज त म हात लाग्दिनँ!`,
      `सरी ${h}, अहिले फुर्सद छैन, साँचो खोज्नु छ!`,
      `आऊ ${h}, दम छ भने दौड लगाऊ!`,
      `सपना देख ${h}, म हावा भन्दा छिटो भाग्छु!`,
    ],
  };
  const pool = lines[lang] ?? lines.en;
  return pool[Math.abs(idx) % pool.length];
};

export const CHAT: LineId[] = ['here', 'danger', 'hide', 'hello'];
export const TIPS = [
  'Hold C or the Crouch button to move slowly and hide your footsteps during Echoing Footsteps.', 'Sprinting makes noise. Walk when the hunter is near.', 'A heartbeat means danger.', 'Stand still and hold Use to repair or rescue.',
  'Furniture can be jumped over.', 'Hunters cannot see inside a wardrobe, but they can search it.', 'A third capture is final.',
  'Repairing generators brings light back to the map.', 'Rescued survivors get brief protection and a burst of speed.',
];
