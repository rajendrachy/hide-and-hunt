export type Look = { skin: number; hair: number; top: number; pants: number; accent: number };
export type Char = { id: string; name: string; role: string; color: number; ability: string; info: string; bio: string; pitch: number; rate: number; female?: boolean; look: Look };
export const CHARS: Char[] = [
  { id: 'runner', name: 'Mira', role: 'Runner', color: 0xe0a458, ability: 'Adrenaline', info: 'Fast, tireless sprint for 4s', bio: 'Courier who knows every shortcut.', pitch: 1.3, rate: 1.15, female: true, look: { skin: 0xc98e6b, hair: 0x2a1610, top: 0xc4642f, pants: 0x2b3147, accent: 0xf2d29b } },
  { id: 'mechanic', name: 'Dev', role: 'Mechanic', color: 0x5aa9e6, ability: 'Overclock', info: 'Double repair speed for 8s', bio: 'Fixes anything, fears the dark.', pitch: 0.95, rate: 1, look: { skin: 0xa86f4c, hair: 0x14100e, top: 0x2f6f9f, pants: 0x3a3a3f, accent: 0xf0c040 } },
  { id: 'medic', name: 'Sana', role: 'Medic', color: 0x7ddf8a, ability: 'Steady Hands', info: 'Double rescue speed for 10s', bio: 'Night nurse. Never leaves a friend.', pitch: 1.1, rate: 0.95, female: true, look: { skin: 0xe0b594, hair: 0x5a2d18, top: 0xd8e2dc, pants: 0x2f6b4f, accent: 0xd63b3b } },
  { id: 'ghost', name: 'Kiran', role: 'Ghost', color: 0xc9b6ff, ability: 'Quiet Steps', info: 'Make no noise for 8s', bio: 'Quiet student who sees too much.', pitch: 1.0, rate: 0.85, look: { skin: 0xd3a27e, hair: 0x6e6a86, top: 0x4b3f73, pants: 0x1f1b2e, accent: 0xc9b6ff } },
];
export type Hunter = { id: string; name: string; ability: string; info: string; bio: string; pitch: number; rate: number; coat: number; face: number; eyes: number };
export const HUNTERS: Hunter[] = [
  { id: 'warden', name: 'The Warden', ability: 'Sense', info: 'Reveal active survivors for 3s', bio: 'A jailer in a cracked iron mask.', pitch: 0.3, rate: 0.8, coat: 0x34343c, face: 0x8c8f96, eyes: 0xff2030 },
  { id: 'scarecrow', name: 'The Scarecrow', ability: 'Sense', info: 'Reveal active survivors for 3s', bio: 'Stitched sackcloth that walks at night.', pitch: 0.6, rate: 0.7, coat: 0x4d3a22, face: 0xb59a66, eyes: 0xffa020 },
  { id: 'hollow', name: 'The Hollow', ability: 'Sense', info: 'Reveal active survivors for 3s', bio: 'A horned shadow with no face.', pitch: 0.1, rate: 0.75, coat: 0x16121f, face: 0x07060a, eyes: 0x66e0ff },
];
export const LINES = {
  hello: 'Stay together.', go: 'Run! Hide, now!', help: 'Help me! Please!', key: 'I found a key!', gen: 'Generator is running!',
  rescue: 'I have got you. Get up!', thanks: 'Thank you!', trap: 'Ah! My leg! It is a trap!', open: 'The exit is open! Go!', escape: 'I made it out!',
  here: 'Over here!', danger: 'The hunter is close!', hide: 'Quick, hide!',
  hunt: 'I can hear you breathing.', caught: 'There you are.', search: 'Come out, little one.',
};
export type LineId = keyof typeof LINES;
export const CHAT: LineId[] = ['here', 'danger', 'hide', 'hello'];
export const TIPS = [
  'Sprinting makes noise. Walk when the hunter is near.', 'A heartbeat means danger.', 'Stand still and hold Use to repair or rescue.',
  'Furniture can be jumped over.', 'Hunters cannot see inside a wardrobe, but they can search it.', 'A third capture is final.',
  'Repairing generators brings light back to the map.', 'Rescued survivors get brief protection and a burst of speed.',
];
