export function assertion(db, id, predicate, params = []) {
  return db.prepare(`INSERT INTO mutation_guards (id, ok)
    VALUES (?, CASE WHEN (${predicate}) THEN 1 ELSE 0 END)`).bind(id, ...params);
}
export function clearAssertion(db, id) {
  return db.prepare('DELETE FROM mutation_guards WHERE id = ?').bind(id);
}
export function isGuardConflict(error) {
  return /mutation_guards|CHECK constraint failed/i.test(String(error?.message || error));
}
