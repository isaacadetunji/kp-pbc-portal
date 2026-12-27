-- =============================================================================
-- Kreston Pedabo PBC Portal — reference seed data
-- Engagement types, the 2-level master taxonomy (7 categories -> folders) and
-- the standard master checklist. Demo users / client / engagement are created
-- by `npm run seed:demo` (scripts/seed-demo.ts) because users must be created
-- through Supabase Auth. Safe to re-run: uses ON CONFLICT on natural keys.
-- The 0011 migration upgrades existing installs to this same end state.
-- =============================================================================

insert into public.engagement_types (code, name, code_prefix, sort_order) values
  ('SA', 'Statutory Audit', 'SA', 10),
  ('INT', 'Interim audit',  'IN', 11),
  ('TX', 'Tax',             'TX', 20),
  ('AD', 'Advisory',        'AD', 30),
  ('DD', 'Due Diligence',   'DD', 40)
on conflict (code) do update set name = excluded.name, code_prefix = excluded.code_prefix, sort_order = excluded.sort_order;

update public.engagement_types set unit_id = (select id from public.units where code = 'AUD') where unit_id is null;

-- -----------------------------------------------------------------------------
-- Taxonomy: 7 high-level categories. Folders live under a category; items under
-- a folder. The file_class column (permanent/current) stays in the database for
-- back-compat but is no longer surfaced in the master-checklist admin UI — the
-- PAF / CYAF categories now express the permanent/current distinction.
-- -----------------------------------------------------------------------------
insert into public.master_categories (code, name, sort_order, description) values
  ('PAF', 'Permanent Audit File', 10, 'Constitutional, ownership and standing documents that carry forward year to year'),
  ('CYAF', 'Current Year Audit File', 20, 'Engagement acceptance, current-year governance and the core accounting records'),
  ('FSA', 'Financial Statement Areas', 30, 'Balance-sheet and profit-or-loss line areas'),
  ('SPEC', 'Specialist & Other Audit Areas', 40, 'Tax, IT, journals, regulatory and legal specialist areas'),
  ('CONF', 'Correspondence & External Confirmations', 50, 'Third-party confirmations and management inquiries'),
  ('COMP', 'Completion & Subsequent Events', 60, 'Going concern, subsequent events and completion'),
  ('OSR', 'Other / Special Requests', 70, 'Advisory, transaction support and anything else requested')
on conflict (code) do update set name = excluded.name, sort_order = excluded.sort_order, description = excluded.description;

-- Drop legacy categories from older seeds (no-op on a fresh install). Safe only
-- once every item has been remapped below; guarded so a category that still owns
-- an item is never removed.
delete from public.master_categories mc
where mc.code not in ('PAF', 'CYAF', 'FSA', 'SPEC', 'CONF', 'COMP', 'OSR')
  and not exists (select 1 from public.master_checklist_items mi where mi.category_id = mc.id);

-- -----------------------------------------------------------------------------
-- Managed default folders, each under its category. Includes empty folders that
-- have no seeded items yet so staff can file requests under them.
-- -----------------------------------------------------------------------------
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

-- -----------------------------------------------------------------------------
-- Master checklist items (guidance = the item's Description shown to the client).
-- columns: code, category, title, guidance, default folder, expected file types
--          (legacy, not enforced), critical, priority, file class, engagement
--          types, sort. Folders are inserted above so the folder trigger is a
--          no-op here.
-- -----------------------------------------------------------------------------
with src (code, cat, title, guidance, folder, ftypes, critical, priority, fclass, types, sort) as (values
  ('GEN-01','PAF','Certificate of Incorporation (CAC)','Certified true copy of the Certificate of Incorporation issued by the Corporate Affairs Commission.','Incorporation & constitution','{pdf,jpg,png}',true,'important',null,'{SA,TX,AD,DD}',10),
  ('GEN-02','PAF','CAC Status Report / Particulars of Directors and Shareholders','Current CAC status report (or Forms CAC 2 and CAC 7 for older companies) showing directors, shareholders and share capital.','Incorporation & constitution','{pdf}',true,'important',null,'{SA,TX,AD,DD}',20),
  ('GEN-03','PAF','Memorandum and Articles of Association (MEMART)','Latest MEMART including any amendments or special resolutions.','Incorporation & constitution','{pdf}',true,'important',null,'{SA,DD}',30),
  ('GEN-04','PAF','Board composition and directors'' KYC','List of directors with appointment dates, plus a valid means of identification for each director and beneficial owner (>=5% interest).','Directors & group structure','{pdf,jpg,png,xlsx}',true,'important',null,'{SA,TX,AD,DD}',40),
  ('GEN-05','PAF','Group structure and organisation chart','Legal group structure (parent, subsidiaries, associates) and a management organisation chart.','Directors & group structure','{pdf,xlsx,docx,png}',false,'normal',null,'{SA,AD,DD}',50),
  ('GEN-06','PAF','Prior year audited financial statements','Signed audited financial statements for the prior year, including the auditor''s report and management letter.','Prior-year file','{pdf}',true,'important',null,'{SA,TX,DD}',60),
  ('GEN-07','CYAF','Signed engagement letter','Engagement letter countersigned by an authorised director.','Engagement acceptance & independence','{pdf}',true,'important',null,'{SA,TX,AD,DD}',70),
  ('GEN-08','CYAF','Board resolution appointing auditors','Board or AGM resolution appointing Kreston Pedabo as auditors for the period.','Engagement acceptance & independence','{pdf}',true,'important',null,'{SA}',80),
  ('GEN-09','CYAF','Professional clearance from predecessor auditor','For first-year engagements only: professional clearance letter / consent from the outgoing auditor.','Engagement acceptance & independence','{pdf}',true,'important',null,'{SA}',90),
  ('GEN-10','CYAF','Minutes of board and shareholders'' meetings','Minutes of all board, committee and general meetings held during the year and up to the date of this request.','Current-year governance','{pdf,docx}',false,'normal',null,'{SA,DD}',100),
  ('GEN-11','PAF','Accounting policies manual and chart of accounts','Current accounting policies, chart of accounts and any changes made during the year.','Standing policies & agreements','{pdf,docx,xlsx}',false,'normal',null,'{SA,AD}',110),
  ('GEN-12','PAF','Significant contracts and agreements','Copies of major contracts entered into or renewed during the year (customers, suppliers, leases, JV agreements).','Standing policies & agreements','{pdf,zip}',false,'normal',null,'{SA,DD}',120),
  ('FST-01','CYAF','Final trial balance','Trial balance at year end in Excel, mapped to financial statement line items.','Financial statements & trial balance','{xlsx,xls,csv}',false,'important',null,'{SA,TX,DD}',10),
  ('FST-02','CYAF','Draft financial statements','Management''s draft financial statements with notes, in Word or Excel.','Financial statements & trial balance','{xlsx,docx,pdf}',false,'important',null,'{SA,DD}',20),
  ('FST-03','CYAF','General ledger (full year)','Full general ledger export for the year in Excel/CSV.','Financial statements & trial balance','{xlsx,csv,zip}',false,'important',null,'{SA,DD}',30),
  ('FST-04','SPEC','Journal entries listing','All manual and system journals posted during the year, including post year-end adjustments.','Tests of journals','{xlsx,csv}',false,'normal',null,'{SA}',40),
  ('FST-05','CYAF','Monthly management accounts','Management accounts for each month of the year.','Financial statements & trial balance','{xlsx,pdf,zip}',false,'normal',null,'{SA,AD,DD}',50),
  ('FST-06','COMP','Budget and forecast','Board-approved budget for the year and forecast for the next 12 months (going concern assessment).','Going concern','{xlsx,pdf}',false,'normal',null,'{SA,AD,DD}',60),
  ('FST-07','COMP','Subsequent events schedule','Significant events between year end and the date of this request, with supporting documents.','Subsequent events','{pdf,docx,xlsx}',false,'normal',null,'{SA,DD}',70),
  ('REV-01','FSA','Revenue analysis by product/customer/month','Breakdown of revenue by stream, major customers and month, reconciled to the TB.','Revenue','{xlsx,csv}',false,'normal',null,'{SA,TX,DD}',10),
  ('REV-02','FSA','Sales invoices register','Listing of all sales invoices issued in the year.','Revenue','{xlsx,csv}',false,'normal',null,'{SA,TX}',20),
  ('REV-03','FSA','Credit notes and returns','Listing of credit notes issued in the year and after year end, with reasons.','Revenue','{xlsx,pdf}',false,'normal',null,'{SA}',30),
  ('REV-04','FSA','Major customer contracts (IFRS 15)','Contracts with key customers, including performance obligations, variable consideration and payment terms.','Revenue','{pdf,zip}',false,'normal',null,'{SA,DD}',40),
  ('REV-05','FSA','Cut-off documents','Last 10 delivery notes/invoices before and first 10 after year end.','Revenue','{pdf,zip,xlsx}',false,'normal',null,'{SA}',50),
  ('REC-01','FSA','Aged receivables listing','Aged trade receivables at year end reconciled to the TB and control account.','Trade & other receivables','{xlsx,csv}',false,'normal',null,'{SA,DD}',10),
  ('REC-02','FSA','Expected credit loss (IFRS 9) computation','ECL model, provision matrix and assumptions used.','Trade & other receivables','{xlsx}',false,'normal',null,'{SA}',20),
  ('REC-03','FSA','Subsequent receipts','Cash received after year end against year-end balances, with bank evidence.','Trade & other receivables','{xlsx,pdf}',false,'normal',null,'{SA}',30),
  ('REC-04','FSA','Prepayments and other receivables schedule','Breakdown of prepayments, staff loans, deposits and other receivables with support.','Trade & other receivables','{xlsx,pdf}',false,'normal',null,'{SA}',40),
  ('INV-01','FSA','Year-end stock count sheets and instructions','Signed stock count sheets, count instructions and summary of differences.','Inventories','{pdf,xlsx,zip}',false,'important',null,'{SA,DD}',10),
  ('INV-02','FSA','Inventory valuation listing','Final priced inventory listing by item, reconciled to the TB.','Inventories','{xlsx,csv}',false,'normal',null,'{SA,DD}',20),
  ('INV-03','FSA','Costing method and overhead absorption','Basis of costing (FIFO/weighted average), overhead absorption workings.','Inventories','{xlsx,docx}',false,'normal',null,'{SA}',30),
  ('INV-04','FSA','Slow-moving and obsolete stock analysis','Ageing of inventory and NRV / obsolescence provision workings.','Inventories','{xlsx}',false,'normal',null,'{SA}',40),
  ('INV-05','FSA','Goods in transit and third-party stock','Confirmations/support for goods in transit and stock held by or for third parties.','Inventories','{pdf,xlsx}',false,'low',null,'{SA}',50),
  ('PPE-01','FSA','Fixed asset register','Fixed asset register with cost, accumulated depreciation and NBV by class, reconciled to the TB.','Property, plant & equipment','{xlsx,csv}',false,'important',null,'{SA,TX,DD}',10),
  ('PPE-02','FSA','Additions with invoices','Schedule of additions with supplier invoices and approvals.','Property, plant & equipment','{xlsx,pdf,zip}',false,'normal',null,'{SA,TX}',20),
  ('PPE-03','FSA','Disposals and write-offs','Schedule of disposals with proceeds, approvals and gain/loss workings.','Property, plant & equipment','{xlsx,pdf}',false,'normal',null,'{SA,TX}',30),
  ('PPE-04','FSA','Title documents for land, buildings and vehicles','Certificates of occupancy, deeds of assignment and vehicle registration documents.','Property, plant & equipment','{pdf,zip}',false,'normal',null,'{SA,DD}',40),
  ('PPE-05','FSA','Capital work in progress and commitments','CWIP schedule and capital commitments at year end.','Property, plant & equipment','{xlsx,pdf}',false,'normal',null,'{SA}',50),
  ('PPE-06','FSA','Leases (IFRS 16) schedule','Lease agreements, right-of-use asset and lease liability computations.','Property, plant & equipment','{xlsx,pdf}',false,'normal',null,'{SA}',60),
  ('PAY-01','FSA','Aged payables listing','Aged trade payables at year end reconciled to the TB.','Trade & other payables','{xlsx,csv}',false,'normal',null,'{SA,DD}',10),
  ('PAY-02','FSA','Supplier statements and reconciliations','Year-end statements from major suppliers with reconciliations.','Trade & other payables','{pdf,xlsx,zip}',false,'normal',null,'{SA}',20),
  ('PAY-03','FSA','Accruals and provisions schedule','Breakdown of accruals and provisions (IAS 37) with basis of estimate.','Trade & other payables','{xlsx}',false,'normal',null,'{SA}',30),
  ('PAY-04','FSA','Payments after year end','Listing of payments made after year end (search for unrecorded liabilities).','Trade & other payables','{xlsx,csv}',false,'normal',null,'{SA}',40),
  ('CSH-01','FSA','Bank statements for all accounts','Statements for every bank account for the full year and the month after year end.','Cash & cash equivalents','{pdf,zip}',false,'important',null,'{SA,DD}',10),
  ('CSH-02','FSA','Year-end bank reconciliations','Signed bank reconciliations for all accounts at year end.','Cash & cash equivalents','{xlsx,pdf}',false,'important',null,'{SA}',20),
  ('CSH-03','CONF','List of bank accounts and signatories','All bank accounts (open and closed in the year) with mandates and signatories, for bank confirmations.','Bank confirmations','{xlsx,pdf}',false,'normal',null,'{SA,DD}',30),
  ('CSH-04','FSA','Cash count certificate','Petty cash count certificate at year end.','Cash & cash equivalents','{pdf,jpg}',false,'low',null,'{SA}',40),
  ('BOR-01','FSA','Loan and facility agreements','Offer letters and agreements for all loans and facilities, including covenants and security.','Borrowings','{pdf,zip}',false,'normal',null,'{SA,DD}',10),
  ('BOR-02','FSA','Loan schedule and interest computation','Movement schedule for each facility with interest computation, reconciled to the TB.','Borrowings','{xlsx}',false,'normal',null,'{SA,DD}',20),
  ('BOR-03','FSA','Covenant compliance calculations','Workings showing compliance (or waiver) with financial covenants at year end.','Borrowings','{xlsx,pdf}',false,'normal',null,'{SA,DD}',30),
  ('HR-01','FSA','Payroll summaries for each month','Monthly payroll summaries reconciled to staff costs in the TB.','Employee benefits & payroll','{xlsx,pdf,zip}',false,'normal',null,'{SA,TX,DD}',10),
  ('HR-02','FSA','Staff list and headcount','Staff list at year end with grade, department and date joined; headcount movement in the year.','Employee benefits & payroll','{xlsx}',false,'normal',null,'{SA,DD}',20),
  ('HR-03','FSA','Pension remittances (PenCom)','Evidence of monthly pension remittances to PFAs and schedules.','Employee benefits & payroll','{pdf,xlsx,zip}',false,'normal',null,'{SA,TX,DD}',30),
  ('HR-04','FSA','NSITF, ITF and NHF remittances','Evidence of statutory remittances for the year.','Employee benefits & payroll','{pdf,zip}',false,'normal',null,'{SA,TX}',40),
  ('HR-05','FSA','Directors'' remuneration schedule','Emoluments of directors and key management personnel.','Employee benefits & payroll','{xlsx}',false,'normal',null,'{SA}',50),
  ('HR-06','FSA','Employee benefit obligations (IAS 19)','Gratuity/defined benefit valuation report and assumptions, if applicable.','Employee benefits & payroll','{pdf,xlsx}',false,'low',null,'{SA}',60),
  ('TAX-01','SPEC','Tax Identification Number (TIN) evidence','Evidence of the company''s TIN registration.','Taxation','{pdf,jpg,png}',true,'important',null,'{TX}',10),
  ('TAX-02','SPEC','Tax Clearance Certificate (TCC)','Current TCC covering the last three years.','Taxation','{pdf,jpg}',false,'important',null,'{SA,TX,DD}',20),
  ('TAX-03','SPEC','Companies Income Tax returns and computations','Filed CIT returns, tax computations, capital allowance schedules and payment receipts for the last three years.','Taxation','{pdf,xlsx,zip}',false,'normal',null,'{SA,TX,DD}',30),
  ('TAX-04','SPEC','VAT returns and remittances','Monthly VAT returns, schedules and payment evidence for the year.','Taxation','{pdf,xlsx,zip}',false,'normal',null,'{SA,TX,DD}',40),
  ('TAX-05','SPEC','Withholding tax returns and credit notes','WHT deducted and remitted schedules, receipts, and WHT credit notes received.','Taxation','{pdf,xlsx,zip}',false,'normal',null,'{SA,TX,DD}',50),
  ('TAX-06','SPEC','PAYE returns and annual filing','Monthly PAYE remittances to the State IRS and annual employer returns.','Taxation','{pdf,xlsx,zip}',false,'normal',null,'{SA,TX,DD}',60),
  ('TAX-07','SPEC','Tax authority correspondence and assessments','Letters, audits, assessments and objections with the tax authorities (federal and state).','Taxation','{pdf,zip}',false,'normal',null,'{SA,TX,DD}',70),
  ('TAX-08','SPEC','Deferred tax computation','Deferred tax workings (temporary differences, rates applied).','Taxation','{xlsx}',false,'normal',null,'{SA,TX}',80),
  ('TAX-09','SPEC','Development levy / education tax computation','Computation and payment evidence for the applicable levy for the period.','Taxation','{xlsx,pdf}',false,'normal',null,'{SA,TX}',90),
  ('LEG-01','SPEC','Litigation and claims schedule','All pending or threatened litigation with solicitors'' names and assessment of outcome.','Litigation & legal matters','{xlsx,pdf,docx}',false,'normal',null,'{SA,DD}',10),
  ('LEG-02','CONF','Solicitors'' details for legal confirmation','Names and addresses of all solicitors used in the year.','Legal / solicitor confirmations','{xlsx,docx}',false,'normal',null,'{SA}',20),
  ('LEG-03','SPEC','Regulatory licences and returns','Operating licences and filings with sector regulators (e.g. CBN, SEC, NAICOM, NCC) as applicable.','Regulatory compliance','{pdf,zip}',false,'normal',null,'{SA,DD}',30),
  ('LEG-04','SPEC','CAC annual returns filed','Evidence of CAC annual returns filed for the last three years.','Regulatory compliance','{pdf}',false,'normal',null,'{SA,DD}',40),
  ('LEG-05','SPEC','FRC registration and filings','Financial Reporting Council of Nigeria registration and filing evidence, where applicable.','Regulatory compliance','{pdf}',false,'low',null,'{SA}',50),
  ('LEG-06','SPEC','Insurance policies schedule','Schedule of insurance policies in force with sums insured and expiry dates.','Regulatory compliance','{xlsx,pdf}',false,'low',null,'{SA,DD}',60),
  ('RPT-01','FSA','Related parties listing','All related parties (entities and individuals) and nature of relationship.','Related party transactions','{xlsx,docx}',false,'normal',null,'{SA,TX,DD}',10),
  ('RPT-02','FSA','Related party transactions and balances','Transactions in the year and balances at year end with each related party, with agreements.','Related party transactions','{xlsx,pdf}',false,'normal',null,'{SA,TX,DD}',20),
  ('RPT-03','FSA','Transfer pricing documentation','TP policy, contemporaneous documentation and TP declaration, where applicable.','Related party transactions','{pdf,docx,zip}',false,'normal',null,'{TX,DD}',30),
  ('OTH-01','COMP','Management representation letter (draft review)','Review and sign the draft representation letter when issued by the engagement team.','Completion & representations','{pdf,docx}',false,'normal',null,'{SA}',10),
  ('OTH-02','OSR','Business plan and financial model','Current business plan and financial model supporting the advisory scope.','Advisory & transaction support','{xlsx,pdf,docx}',false,'normal',null,'{AD,DD}',20),
  ('OTH-03','OSR','Data room index','Index of documents provided for due diligence.','Advisory & transaction support','{xlsx,pdf}',false,'normal',null,'{DD}',30),
  ('OTH-04','OSR','Other information requested','Any other information requested by the engagement team.','Other requests','{pdf,xlsx,docx,zip}',false,'low',null,'{SA,TX,AD,DD}',99),
  ('JNL-01','SPEC','General ledger journal listing for the year','Complete listing of every journal posted in the year (system and manual) with journal number, posting date, effective date, preparer, approver, account, amount and narration, reconciled to the trial balance movements.','Tests of journals','{}',false,'important','current','{SA,DD}',10),
  ('JNL-02','SPEC','Users who can post journals and their access rights','System report of all users able to create, post or approve journals in the accounting system, with their roles/access rights and any changes made during the year.','Tests of journals','{}',false,'normal','current','{SA}',20),
  ('JNL-03','SPEC','Manual, top-side journals and period-end adjustments with approvals','Listing of manual and top-side (consolidation/reporting) journals and all period-end adjustments, with supporting documents and evidence of review and approval.','Tests of journals','{}',false,'normal','current','{SA,DD}',30),
  ('JNL-04','SPEC','Journal approval policy','Policy or procedures for preparing, reviewing and approving journals, including authority limits and segregation of duties.','Tests of journals','{}',false,'normal','permanent','{SA}',40),
  ('EST-01','FSA','ECL / impairment of receivables model','Expected credit loss (IFRS 9) model for receivables: provision matrix or PD/LGD approach, data inputs, forward-looking information and reconciliation to the allowance in the TB.','Accounting estimates, provisions & fair value','{}',false,'normal','current','{SA,DD}',10),
  ('EST-02','FSA','Impairment assessments of non-financial assets','Impairment indicators review and, where required, value-in-use or fair value less costs of disposal workings for PPE, intangibles, goodwill and investments (IAS 36).','Accounting estimates, provisions & fair value','{}',false,'normal','current','{SA,DD}',20),
  ('EST-03','FSA','Provisions and contingent liabilities schedule','Schedule of provisions and contingent liabilities (IAS 37) with movements, basis of each estimate and supporting correspondence.','Accounting estimates, provisions & fair value','{}',false,'normal','current','{SA,DD}',30),
  ('EST-04','FSA','Useful lives and residual values review','Management''s annual review of useful lives, residual values and depreciation methods by asset class, with any changes made.','Accounting estimates, provisions & fair value','{}',false,'low','current','{SA}',40),
  ('EST-05','FSA','Fair value measurements and valuation reports','Valuation reports (e.g. property, investments, biological assets, financial instruments), the valuer''s engagement terms and the fair value hierarchy disclosures (IFRS 13).','Accounting estimates, provisions & fair value','{}',false,'normal','current','{SA,DD}',50),
  ('EST-06','FSA','Key assumptions and sensitivity analysis','Summary of the key assumptions behind significant estimates and the sensitivity of the results to reasonably possible changes.','Accounting estimates, provisions & fair value','{}',false,'normal','current','{SA}',60),
  ('GCA-01','COMP','Management''s going concern assessment','Board-approved assessment of the entity''s ability to continue as a going concern for at least 12 months from the approval of the financial statements, with the key judgements made.','Going concern','{}',false,'important','current','{SA,DD}',10),
  ('GCA-02','COMP','12-month cash flow forecast','Monthly cash flow forecast covering at least 12 months from the expected date of approval of the financial statements, with assumptions.','Going concern','{}',false,'normal','current','{SA,DD}',20),
  ('GCA-03','COMP','Borrowing facilities and covenant compliance','Facilities available (limits, maturity and renewal status) and covenant compliance calculations at year end and over the forecast period.','Going concern','{}',false,'normal','current','{SA,DD}',30),
  ('GCA-04','COMP','Post year-end management accounts','Management accounts for each month after the year end up to the latest available period.','Going concern','{}',false,'normal','current','{SA,DD}',40),
  ('GCA-05','COMP','Board minutes on financing','Minutes and papers of board meetings that discussed financing, capital, liquidity or support from shareholders and lenders.','Going concern','{}',false,'normal','current','{SA}',50),
  ('ITE-01','SPEC','List of systems and applications','Systems and applications relevant to financial reporting (accounting, ERP, payroll, banking, inventory) with versions, hosting and the owners responsible.','IT environment & general controls','{}',false,'normal','permanent','{SA,DD}',10),
  ('ITE-02','SPEC','IT general controls policies','IT policies and procedures covering access security, change management, operations, backup and incident management.','IT environment & general controls','{}',false,'normal','permanent','{SA}',20),
  ('ITE-03','SPEC','User access listing and access reviews','Current user listing for each key system with roles, plus evidence of periodic user access reviews and of removing leavers.','IT environment & general controls','{}',false,'normal','current','{SA}',30),
  ('ITE-04','SPEC','Change management log','Log of system changes, upgrades and patches in the year with test and approval evidence.','IT environment & general controls','{}',false,'low','current','{SA}',40),
  ('ITE-05','SPEC','Backup and recovery','Backup schedule and evidence of backups and restore tests performed in the year, and the disaster recovery plan.','IT environment & general controls','{}',false,'low','current','{SA}',50),
  ('ITE-06','SPEC','Service organisation (SOC) reports for outsourced systems','SOC 1 / ISAE 3402 reports (and bridge letters) for outsourced or cloud systems used in financial reporting, e.g. payroll bureau or hosted ERP.','IT environment & general controls','{}',false,'normal','current','{SA,DD}',60)
), upserted as (
  insert into public.master_checklist_items (code, category_id, title, guidance, default_folder, expected_file_types,
                                             is_critical, default_priority, file_class, sort_order)
  select s.code, c.id, s.title, s.guidance, s.folder, s.ftypes::text[], s.critical, s.priority::public.item_priority,
         s.fclass::public.file_class, s.sort
  from src s join public.master_categories c on c.code = s.cat
  on conflict (code) do update set
    category_id = excluded.category_id, title = excluded.title, guidance = excluded.guidance,
    default_folder = excluded.default_folder, expected_file_types = excluded.expected_file_types,
    is_critical = excluded.is_critical, default_priority = excluded.default_priority,
    file_class = coalesce(excluded.file_class, public.master_checklist_items.file_class),
    sort_order = excluded.sort_order
  returning id, code
)
insert into public.master_item_engagement_types (master_item_id, engagement_type_id)
select u.id, t.id
from upserted u
join src s on s.code = u.code
join public.engagement_types t on t.code = any(s.types::text[]) or (t.code = 'INT' and 'SA' = any(s.types::text[]))
on conflict do nothing;

-- File classes for the standard items. Only fills items that have none yet
-- (so later choices made in the portal are kept) and does not bump master
-- revisions; engagement items without a class pick it up from their master.
do $$
begin
  perform set_config('app.master_quiet', 'on', true);
  update public.master_checklist_items set file_class = 'permanent'
  where file_class is null and code in (
    'GEN-01','GEN-02','GEN-03','GEN-04','GEN-05','GEN-06','GEN-09','GEN-11','GEN-12',
    'PPE-04','BOR-01','TAX-01','LEG-03','JNL-04','ITE-01','ITE-02');
  update public.master_checklist_items set file_class = 'current' where file_class is null;
  perform set_config('app.master_quiet', '', true);
  update public.request_items ri set file_class = mi.file_class
  from public.master_checklist_items mi
  where ri.master_item_id = mi.id and ri.file_class is null and mi.file_class is not null;
end $$;
