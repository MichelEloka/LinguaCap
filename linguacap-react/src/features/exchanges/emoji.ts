/**
 * Émojis de la messagerie (EVO-129) : jeu intégré, sans dépendance ni téléchargement, en catégories courantes. Émojis
 * Unicode 13 au plus (affichés par les systèmes récents) ; les lecteurs d'écran en lisent le nom. Les derniers émojis
 * choisis sont gardés sur l'appareil (« Récents »).
 */

export interface EmojiCategory { id: string; label: string; icon: string; emojis: readonly string[] }

const split = (list: string) => list.trim().split(/\s+/);

export const emojiCategories: readonly EmojiCategory[] = [
  { id: 'smileys', label: 'Smileys', icon: '😀', emojis: split(`
    😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😗 😚 😙 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄
    😬 😌 😔 😪 🤤 😴 😷 🤒 🤕 🤢 🤧 🥵 🥶 🥴 😵 🤯 🤠 🥳 😎 🤓 🧐 😕 😟 🙁 😮 😯 😲 😳 🥺 😦 😧 😨 😰 😥 😢 😭 😱 😖
    😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬 😈 💀 💩 🤡 👻 👽 🤖 😺 😸 😹 😻 😼 😽 🙀 😿 😾`) },
  { id: 'people', label: 'Gestes et personnes', icon: '👋', emojis: split(`
    👋 🤚 🖐️ ✋ 🖖 👌 🤌 🤏 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 👐 🤲 🤝 🙏 ✍️ 💪 🧠 👀 👁️ 👄
    👶 🧒 👦 👧 🧑 👱 👨 👩 🧔 👴 👵 🙋 🙆 🙅 🤷 🤦 🙇 💁 🧑‍🎓 👩‍🎓 👨‍🎓 🧑‍🏫 👩‍🏫 👨‍🏫 🧑‍💻 👩‍💻 👨‍💻 🧑‍🍳 👪 💃 🕺 🏃 🚶`) },
  { id: 'hearts', label: 'Cœurs et symboles', icon: '❤️', emojis: split(`
    ❤️ 🧡 💛 💚 💙 💜 🤎 🖤 🤍 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 💯 💢 💥 💫 💦 💨 💬 💭 💤 ✨ ⭐ 🌟 🔥 🎉 🎊 ✅ ☑️ ✔️ ❌ ❎
    ❓ ❔ ❗ ❕ ⚠️ 🚫 ⛔ ➕ ➖ ➗ ✖️ ♻️ 🔴 🟠 🟡 🟢 🔵 🟣 ⚫ ⚪ 🟥 🟩 🟦 ⬆️ ⬇️ ➡️ ⬅️ 🔁 🆗 🆕 🆒 🔟`) },
  { id: 'nature', label: 'Animaux et nature', icon: '🐻', emojis: split(`
    🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🙈 🙉 🙊 🐔 🐧 🐦 🐤 🦆 🦉 🐺 🐴 🦄 🐝 🐛 🦋 🐌 🐞 🐢 🐍 🐙 🐬 🐳 🐟
    🦀 🐘 🦒 🦓 🐪 🦘 🐿️ 🦔 🌵 🎄 🌲 🌳 🌴 🌱 🌿 🍀 🍁 🍂 🌷 🌹 🌺 🌸 🌼 🌻 🌞 🌝 🌙 🌍 ⭐ ⚡ ☀️ ⛅ ☁️ 🌧️ ⛈️ ❄️ ☃️ 🌈 🌊`) },
  { id: 'food', label: 'Nourriture et boissons', icon: '🍎', emojis: split(`
    🍏 🍎 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🍒 🍑 🥭 🍍 🥥 🥝 🍅 🥑 🥦 🥕 🌽 🥔 🧄 🧅 🥐 🥖 🥨 🥯 🧀 🥚 🍳 🥞 🥓 🍗 🍖 🌭 🍔 🍟 🍕
    🥪 🥙 🌮 🍝 🍜 🍲 🍣 🍱 🥗 🍿 🧁 🍰 🎂 🍮 🍭 🍬 🍫 🍩 🍪 ☕ 🍵 🧃 🥤 🍺 🍻 🥂 🍷 🥛`) },
  { id: 'activities', label: 'Activités et voyages', icon: '⚽', emojis: split(`
    ⚽ 🏀 🏈 ⚾ 🎾 🏐 🏉 🎱 🏓 🏸 🥅 ⛳ 🎣 🎿 ⛷️ 🏂 🏋️ 🚴 🏊 🧘 🏆 🥇 🥈 🥉 🏅 🎖️ 🎯 🎮 🎲 🧩 ♟️ 🎨 🎭 🎤 🎧 🎼 🎹 🥁
    🎸 🎻 🎬 📸 🚗 🚕 🚌 🚎 🚑 🚒 🚲 🛴 🚂 🚆 🚇 ✈️ 🚀 🛳️ ⛵ 🏠 🏡 🏫 🏥 🏰 🗼 ⛪ 🏖️ 🏔️ 🗺️ 🧭 🎡 🎢`) },
  { id: 'objects', label: 'Objets et école', icon: '📚', emojis: split(`
    📚 📖 📕 📗 📘 📙 📓 📒 📝 ✏️ ✒️ 🖊️ 🖍️ 📏 📐 📌 📍 📎 ✂️ 🗂️ 📁 📅 📆 🗓️ 📊 📈 📉 💼 🎒 🎓 🏷️ 🔖 💡 🔦 🔍 🔎
    💻 🖥️ ⌨️ 🖱️ 📱 ☎️ 📞 📧 ✉️ 📨 📦 🎁 🎈 🔔 🔕 📣 📢 ⏰ ⏳ ⌛ ⏱️ 🔑 🔒 🔓 🧸 🪁 💰 💶 🧾 🗝️ 🛒 🧳`) },
  { id: 'flags', label: 'Drapeaux', icon: '🏁', emojis: split(`
    🏁 🚩 🏳️ 🏴 🏳️‍🌈 🇩🇪 🇦🇹 🇨🇭 🇱🇮 🇱🇺 🇧🇪 🇫🇷 🇨🇦 🇲🇦 🇩🇿 🇹🇳 🇸🇳 🇨🇮 🇨🇲 🇨🇩 🇲🇬 🇭🇹 🇬🇧 🇮🇪 🇺🇸 🇪🇸 🇵🇹 🇮🇹 🇳🇱 🇵🇱
    🇬🇷 🇸🇪 🇳🇴 🇩🇰 🇫🇮 🇺🇦 🇹🇷 🇯🇵 🇨🇳 🇮🇳 🇧🇷 🇲🇽 🇪🇺`) },
];

const RECENT_KEY = 'linguacap.emoji.recent';
const RECENT_MAX = 24;

/** Derniers émojis choisis sur cet appareil (les plus récents d'abord). */
export function recentEmojis(): string[] {
  try {
    const saved = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? '[]') as unknown;
    return Array.isArray(saved) ? saved.filter((item): item is string => typeof item === 'string' && item.length <= 16).slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

export function rememberEmoji(emoji: string) {
  try {
    const next = [emoji, ...recentEmojis().filter((item) => item !== emoji)].slice(0, RECENT_MAX);
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Stockage indisponible : la liste « Récents » reste vide.
  }
}

/** Insère un texte à la position du curseur d'un champ (ou à la fin) ; renvoie le nouveau texte et la position. */
export function insertAt(value: string, insert: string, start: number | null, end: number | null) {
  const from = start ?? value.length;
  const to = end ?? from;
  const text = value.slice(0, from) + insert + value.slice(to);
  return { text, caret: from + insert.length };
}
