export function createChatSubmitLock() {
  let locked = false;

  return {
    acquire() {
      if (locked) {
        return false;
      }
      locked = true;
      return true;
    },
    release() {
      locked = false;
    },
  };
}
