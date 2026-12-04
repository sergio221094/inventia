/** Sin tildes ni mayúsculas: "perez" encuentra "Pérez". */
const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();

/** Elementos que contienen la búsqueda en alguno de los textos indicados. */
export function filterBy<T>(
  items: T[],
  search: string,
  texts: (item: T) => (string | null | undefined)[],
): T[] {
  const term = normalize(search);
  return items.filter((item) =>
    texts(item).some((text) => normalize(text ?? '').includes(term)),
  );
}

export const filterByName = <T extends { fullName: string; username: string }>(
  users: T[],
  search: string,
) => filterBy(users, search, (user) => [user.fullName, user.username]);
