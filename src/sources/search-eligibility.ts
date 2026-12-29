// Only automatic discovery uses this narrower set. A path must identify one
// source record and one active artifact. Historical copies do not compete.
export function archiveJoin(excludedParameter: number): string {
  return `join (
    select * from (
      select a.id, s.status, s.category, a.retention_status, s.source_date::text as source_date,
             p.path, count(*) filter (where a.retention_status = 'active') over same_path as active_count,
             min(s.id::text) over same_path = max(s.id::text) over same_path as one_source
      from brain.sources s join brain.source_artifacts a on a.source_id = s.id
      cross join lateral (select regexp_replace(coalesce(a.metadata->>'local_path',
        a.external_id, a.storage_path, s.metadata->>'local_path', s.label), '^/*(sources/)?', '', 'i') as path) p
      where s.brain_id = $1
      window same_path as (partition by lower(p.path))
    ) candidates
    where status = 'processed' and retention_status = 'active' and one_source and active_count = 1
      and lower(trim(category)) not in ('personal','working','archive')
      and lower(trim(category)) <> all($${excludedParameter}::text[])
      and lower(split_part(path, '/', 1)) <> all($${excludedParameter}::text[])
      and lower(trim(path)) !~ '(^|/)(log|journal)[.]md$'
      and path = trim(path) and path <> '' and position(chr(92) in path) = 0 and lower(path) !~ '(^|/)(personal|working|archive|[.][.])(/|$)'
  ) eligible on eligible.id = a.id`;
}
