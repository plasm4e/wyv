// Shared by the browser and the server.
export const EMOJIS = ['👍', '❤️', '😂', '😮', '👏', '🔥', '🎉', '🎵'];

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'; // no look-alikes (i/l/1, o/0)
export const ROOM_CODE = /^[a-z0-9]{10}$/;

export function newRoomCode() {
  let code = '';
  while (code.length < 10) {
    const [byte] = crypto.getRandomValues(new Uint8Array(1));
    if (byte < 248) code += ALPHABET[byte % 31]; // 248 = 31 * 8, keeps it unbiased
  }
  return code;
}
