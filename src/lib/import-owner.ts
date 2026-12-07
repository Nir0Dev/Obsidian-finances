function words(text: string) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/\p{L}+/gu) ?? [];
}

export function suggestsOwnTransfer(description: string, owner: string) {
  const name = words(owner);
  const tokens = words(description);
  if (name.length < 2 || !tokens.some(word => ["transferencia", "transferencias", "transf"].includes(word))) return false;
  // Bank statements sometimes put surnames first. Require the entire name together.
  const signature = name.sort().join(" ");
  return tokens.some((_, i) => tokens.slice(i, i + name.length).sort().join(" ") === signature);
}
