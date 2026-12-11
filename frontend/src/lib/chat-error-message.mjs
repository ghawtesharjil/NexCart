export function getChatErrorMessage(status, detail) {
  if (status === 400 && typeof detail === "string") {
    return detail;
  }
  if (status === 429) {
    return "The chat is busy. Please wait a moment and try again.";
  }
  if ([502, 503, 504].includes(status)) {
    return "The assistant is temporarily unavailable. Please try again later.";
  }
  return "The chat service is unavailable. Please try again.";
}
