-- =============================================================================
-- 0011: Master checklist taxonomy — 7 categories, folders under categories.
--
-- Restructures the old (conflated) category/folder taxonomy into a clean 2-level
-- taxonomy: 7 high-level CATEGORIES, each owning FOLDERS, with items under
-- folders. Every existing item code (GEN-01, FST-01, …) is kept stable; only its
-- category_id and default_folder change. The file_class column is untouched
-- (kept for back-compat; just no longer surfaced in the admin UI).
--
-- Idempotent and safe to re-run; runs inside Supabase's single migration
-- transaction. Bulk re-categorisation is wrapped in app.master_quiet so it does
-- not bump master revisions or spam "master updated" notices. No min()/max()
-- over uuid anywhere.
--
-- The seed (supabase/seed.sql) converges to this same end state for fresh
-- installs.
-- =============================================================================

-- Folders now belong to a category.
alter table public.master_folders
  add column if not exists category_id uuid references public.master_categories (id) on delete set null;

-- 1. Upsert the 7 new categories.
insert into public.master_categories (code, name, sort_order, description) values
  ('PAF', 'Permanent Audit File', 10, 'Constitutional, ownership and standing documents that carry forward year to year'),
  ('CYAF', 'Current Year Audit File', 20, 'Engagement acceptance, current-year governance and the core accounting records'),
  ('FSA', 'Financial Statement Areas', 30, 'Balance-sheet and profit-or-loss line areas'),
  ('SPEC', 'Specialist & Other Audit Areas', 40, 'Tax, IT, journals, regulatory and legal specialist areas'),
  ('CONF', 'Correspondence & External Confirmations', 50, 'Third-party confirmations and management inquiries'),
  ('COMP', 'Completion & Subsequent Events', 60, 'Going concern, subsequent events and completion'),
  ('OSR', 'Other / Special Requests', 70, 'Advisory, transaction support and anything else requested')
on conflict (code) do update set name = excluded.name, sort_order = excluded.sort_order, description = excluded.description;

-- 2. Rebuild the managed folder list with each folder's category and sort order.
insert into public.master_folders (name, sort_order, category_id)
select v.name, v.sort_order, c.id
from (values
  ('Incorporation & constitution', 10, 'PAF'),
  ('Directors & group structure', 20, 'PAF'),
  ('Standing policies & agreements', 30, 'PAF'),
  ('Prior-year file', 40, 'PAF'),
  ('Engagement acceptance & independence', 50, 'CYAF'),
  ('Current-year governance', 60, 'CYAF'),
  ('Financial statements & trial balance', 70, 'CYAF'),
  ('Revenue', 80, 'FSA'),
  ('Trade & other receivables', 90, 'FSA'),
  ('Inventories', 100, 'FSA'),
  ('Property, plant & equipment', 110, 'FSA'),
  ('Cash & cash equivalents', 120, 'FSA'),
  ('Borrowings', 130, 'FSA'),
  ('Trade & other payables', 140, 'FSA'),
  ('Employee benefits & payroll', 150, 'FSA'),
  ('Accounting estimates, provisions & fair value', 160, 'FSA'),
  ('Related party transactions', 170, 'FSA'),
  ('Intangible assets', 180, 'FSA'),
  ('Investment property', 190, 'FSA'),
  ('Investments', 200, 'FSA'),
  ('Share capital & reserves', 210, 'FSA'),
  ('Cost of sales & operating expenses', 220, 'FSA'),
  ('Other income & expenses', 230, 'FSA'),
  ('Finance income & costs', 240, 'FSA'),
  ('Taxation (current & deferred)', 250, 'FSA'),
  ('Taxation', 260, 'SPEC'),
  ('Tests of journals', 270, 'SPEC'),
  ('IT environment & general controls', 280, 'SPEC'),
  ('Regulatory compliance', 290, 'SPEC'),
  ('Litigation & legal matters', 300, 'SPEC'),
  ('Group audit & components', 310, 'SPEC'),
  ('Bank confirmations', 320, 'CONF'),
  ('Legal / solicitor confirmations', 330, 'CONF'),
  ('Trade receivable (customer) confirmations', 340, 'CONF'),
  ('Trade payable (supplier) confirmations', 350, 'CONF'),
  ('Other third-party confirmations', 360, 'CONF'),
  ('Management inquiries', 370, 'CONF'),
  ('Going concern', 380, 'COMP'),
  ('Subsequent events', 390, 'COMP'),
  ('Completion & representations', 400, 'COMP'),
  ('Advisory & transaction support', 410, 'OSR'),
  ('Other requests', 420, 'OSR')
) as v(name, sort_order, cat)
join public.master_categories c on c.code = v.cat
on conflict ((lower(name))) do update set sort_order = excluded.sort_order, category_id = excluded.category_id;

-- 3. Remap every existing master item to its new category + folder (data-driven,
--    matched by code; only items that exist are touched). Quiet so revisions are
--    not bumped.
do $$
begin
  perform set_config('app.master_quiet', 'on', true);
  update public.master_checklist_items mi set
    category_id = c.id,
    default_folder = m.folder
  from (values
    ('GEN-01', 'PAF', 'Incorporation & constitution'),
    ('GEN-02', 'PAF', 'Incorporation & constitution'),
    ('GEN-03', 'PAF', 'Incorporation & constitution'),
    ('GEN-04', 'PAF', 'Directors & group structure'),
    ('GEN-05', 'PAF', 'Directors & group structure'),
    ('GEN-06', 'PAF', 'Prior-year file'),
    ('GEN-07', 'CYAF', 'Engagement acceptance & independence'),
    ('GEN-08', 'CYAF', 'Engagement acceptance & independence'),
    ('GEN-09', 'CYAF', 'Engagement acceptance & independence'),
    ('GEN-10', 'CYAF', 'Current-year governance'),
    ('GEN-11', 'PAF', 'Standing policies & agreements'),
    ('GEN-12', 'PAF', 'Standing policies & agreements'),
    ('FST-01', 'CYAF', 'Financial statements & trial balance'),
    ('FST-02', 'CYAF', 'Financial statements & trial balance'),
    ('FST-03', 'CYAF', 'Financial statements & trial balance'),
    ('FST-04', 'SPEC', 'Tests of journals'),
    ('FST-05', 'CYAF', 'Financial statements & trial balance'),
    ('FST-06', 'COMP', 'Going concern'),
    ('FST-07', 'COMP', 'Subsequent events'),
    ('REV-01', 'FSA', 'Revenue'),
    ('REV-02', 'FSA', 'Revenue'),
    ('REV-03', 'FSA', 'Revenue'),
    ('REV-04', 'FSA', 'Revenue'),
    ('REV-05', 'FSA', 'Revenue'),
    ('REC-01', 'FSA', 'Trade & other receivables'),
    ('REC-02', 'FSA', 'Trade & other receivables'),
    ('REC-03', 'FSA', 'Trade & other receivables'),
    ('REC-04', 'FSA', 'Trade & other receivables'),
    ('INV-01', 'FSA', 'Inventories'),
    ('INV-02', 'FSA', 'Inventories'),
    ('INV-03', 'FSA', 'Inventories'),
    ('INV-04', 'FSA', 'Inventories'),
    ('INV-05', 'FSA', 'Inventories'),
    ('PPE-01', 'FSA', 'Property, plant & equipment'),
    ('PPE-02', 'FSA', 'Property, plant & equipment'),
    ('PPE-03', 'FSA', 'Property, plant & equipment'),
    ('PPE-04', 'FSA', 'Property, plant & equipment'),
    ('PPE-05', 'FSA', 'Property, plant & equipment'),
    ('PPE-06', 'FSA', 'Property, plant & equipment'),
    ('PAY-01', 'FSA', 'Trade & other payables'),
    ('PAY-02', 'FSA', 'Trade & other payables'),
    ('PAY-03', 'FSA', 'Trade & other payables'),
    ('PAY-04', 'FSA', 'Trade & other payables'),
    ('CSH-01', 'FSA', 'Cash & cash equivalents'),
    ('CSH-02', 'FSA', 'Cash & cash equivalents'),
    ('CSH-03', 'CONF', 'Bank confirmations'),
    ('CSH-04', 'FSA', 'Cash & cash equivalents'),
    ('BOR-01', 'FSA', 'Borrowings'),
    ('BOR-02', 'FSA', 'Borrowings'),
    ('BOR-03', 'FSA', 'Borrowings'),
    ('HR-01', 'FSA', 'Employee benefits & payroll'),
    ('HR-02', 'FSA', 'Employee benefits & payroll'),
    ('HR-03', 'FSA', 'Employee benefits & payroll'),
    ('HR-04', 'FSA', 'Employee benefits & payroll'),
    ('HR-05', 'FSA', 'Employee benefits & payroll'),
    ('HR-06', 'FSA', 'Employee benefits & payroll'),
    ('TAX-01', 'SPEC', 'Taxation'),
    ('TAX-02', 'SPEC', 'Taxation'),
    ('TAX-03', 'SPEC', 'Taxation'),
    ('TAX-04', 'SPEC', 'Taxation'),
    ('TAX-05', 'SPEC', 'Taxation'),
    ('TAX-06', 'SPEC', 'Taxation'),
    ('TAX-07', 'SPEC', 'Taxation'),
    ('TAX-08', 'SPEC', 'Taxation'),
    ('TAX-09', 'SPEC', 'Taxation'),
    ('LEG-01', 'SPEC', 'Litigation & legal matters'),
    ('LEG-02', 'CONF', 'Legal / solicitor confirmations'),
    ('LEG-03', 'SPEC', 'Regulatory compliance'),
    ('LEG-04', 'SPEC', 'Regulatory compliance'),
    ('LEG-05', 'SPEC', 'Regulatory compliance'),
    ('LEG-06', 'SPEC', 'Regulatory compliance'),
    ('RPT-01', 'FSA', 'Related party transactions'),
    ('RPT-02', 'FSA', 'Related party transactions'),
    ('RPT-03', 'FSA', 'Related party transactions'),
    ('OTH-01', 'COMP', 'Completion & representations'),
    ('OTH-02', 'OSR', 'Advisory & transaction support'),
    ('OTH-03', 'OSR', 'Advisory & transaction support'),
    ('OTH-04', 'OSR', 'Other requests'),
    ('JNL-01', 'SPEC', 'Tests of journals'),
    ('JNL-02', 'SPEC', 'Tests of journals'),
    ('JNL-03', 'SPEC', 'Tests of journals'),
    ('JNL-04', 'SPEC', 'Tests of journals'),
    ('EST-01', 'FSA', 'Accounting estimates, provisions & fair value'),
    ('EST-02', 'FSA', 'Accounting estimates, provisions & fair value'),
    ('EST-03', 'FSA', 'Accounting estimates, provisions & fair value'),
    ('EST-04', 'FSA', 'Accounting estimates, provisions & fair value'),
    ('EST-05', 'FSA', 'Accounting estimates, provisions & fair value'),
    ('EST-06', 'FSA', 'Accounting estimates, provisions & fair value'),
    ('GCA-01', 'COMP', 'Going concern'),
    ('GCA-02', 'COMP', 'Going concern'),
    ('GCA-03', 'COMP', 'Going concern'),
    ('GCA-04', 'COMP', 'Going concern'),
    ('GCA-05', 'COMP', 'Going concern'),
    ('ITE-01', 'SPEC', 'IT environment & general controls'),
    ('ITE-02', 'SPEC', 'IT environment & general controls'),
    ('ITE-03', 'SPEC', 'IT environment & general controls'),
    ('ITE-04', 'SPEC', 'IT environment & general controls'),
    ('ITE-05', 'SPEC', 'IT environment & general controls'),
    ('ITE-06', 'SPEC', 'IT environment & general controls')
)  as m(code, cat, folder)
  join public.master_categories c on c.code = m.cat
  where mi.code = m.code;
  perform set_config('app.master_quiet', '', true);
end $$;

-- 4. Drop the now-unused OLD categories (anything whose code is not one of the 7
--    new codes). Run AFTER the remap so nothing is orphaned.
--
--    request_items carries a nullable category_id FK (request_items_category_id_fkey,
--    NO ACTION) that can still point at an OLD category on a live database, so it
--    must be repointed BEFORE the delete or the delete fails with 23503. First move
--    each request item to the new category of its master item; then null any that
--    still reference an old category; finally delete, guarded against both tables.
update public.request_items ri
   set category_id = mi.category_id
  from public.master_checklist_items mi
 where ri.master_item_id = mi.id
   and mi.category_id is not null
   and ri.category_id is distinct from mi.category_id;

update public.request_items ri
   set category_id = null
 where ri.category_id is not null
   and not exists (
     select 1 from public.master_categories mc
      where mc.id = ri.category_id
        and mc.code in ('PAF', 'CYAF', 'FSA', 'SPEC', 'CONF', 'COMP', 'OSR')
   );

delete from public.master_categories mc
where mc.code not in ('PAF', 'CYAF', 'FSA', 'SPEC', 'CONF', 'COMP', 'OSR')
  and not exists (select 1 from public.master_checklist_items mi where mi.category_id = mc.id)
  and not exists (select 1 from public.request_items ri where ri.category_id = mc.id);

-- 5. Retire the old numbered folders from the managed palette (they were the
--    pre-0011 seeded folders, now replaced by the categorised list above). Safe:
--    engagement folders are per-engagement text copies, not FKs, so existing
--    engagements keep their folder names; this only tidies the pick list.
delete from public.master_folders
where lower(name) in (
  '01 permanent file', 'current file', '02 financial statements', '03 revenue',
  '04 receivables', '05 inventory', '06 ppe', '07 payables & accruals',
  '08 cash & bank', '09 borrowings', '10 payroll & hr', '11 tax',
  '12 legal & regulatory', '13 related parties', '14 other', '15 journals',
  '16 estimates', '17 going concern', '18 it environment'
);
