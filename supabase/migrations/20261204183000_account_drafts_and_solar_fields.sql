-- Drafts are collected before an account exists. Solar Exit uses the intake from the customer dialog.

alter table public.form_fields
  add column if not exists on_draft boolean not null default false,
  add column if not exists multiple boolean not null default false;

create table if not exists public.account_drafts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  vertical_id uuid not null references public.verticals (id) on delete cascade,
  status_id uuid references public.statuses (id) on delete set null,
  intake jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists account_drafts_touch_updated_at on public.account_drafts;
create trigger account_drafts_touch_updated_at
before update on public.account_drafts
for each row execute function public.touch_updated_at();

alter table public.account_drafts enable row level security;

drop policy if exists account_drafts_select on public.account_drafts;
drop policy if exists account_drafts_insert on public.account_drafts;
drop policy if exists account_drafts_update on public.account_drafts;
drop policy if exists account_drafts_delete on public.account_drafts;

create policy account_drafts_select on public.account_drafts
for select to authenticated
using (public.can_view_account_row(organization_id, vertical_id, created_by));

create policy account_drafts_insert on public.account_drafts
for insert to authenticated
with check (public.can_edit_account_row(organization_id, vertical_id, created_by));

create policy account_drafts_update on public.account_drafts
for update to authenticated
using (public.can_edit_account_row(organization_id, vertical_id, created_by))
with check (public.can_edit_account_row(organization_id, vertical_id, created_by));

create policy account_drafts_delete on public.account_drafts
for delete to authenticated
using (public.can_edit_account_row(organization_id, vertical_id, created_by));

grant select, insert, update, delete on public.account_drafts to authenticated;

update public.accounts
set status_id = null
where vertical_id in (select id from public.verticals where slug = 'solar-exit');

delete from public.statuses
where vertical_id in (select id from public.verticals where slug = 'solar-exit');

insert into public.statuses (organization_id, vertical_id, label, position, is_closed)
select v.organization_id, v.id, status.label, status.position, status.is_closed
from public.verticals v
cross join (
  values
      ('New', 0, false),
      ('Appointment Set', 1, false),
      ('Follow up - Needs appointment set', 2, false),
      ('Follow up appointment set', 3, false),
      ('Under Review', 4, false),
      ('Approved for Sale', 5, false),
      ('Sold - Waiting for Funding', 6, false),
      ('Sold - FUNDED', 7, false),
      ('Welcome call complete', 8, false),
      ('Submitted to Law firm approval', 9, false),
      ('Commission Paid/ Funded deal M1', 10, false),
      ('Case accepted by law firm - Final Commission', 11, false),
      ('Deal Lost', 12, true),
      ('Credit Decline', 13, true),
      ('Case Declined', 14, true),
      ('Customer Opt-in', 15, false),
      ('Case Closed - Finalized (Accepted case)', 16, true),
      ('Clawback initiated', 17, true),
      ('Strive - New Lead', 18, false),
      ('Mailer - New Lead', 19, false),
      ('ESG Lead', 20, false),
      ('Send to JJ Law', 21, false),
      ('Send to Prestwood Law', 22, false),
      ('Send to Thompson Law', 23, false)
) as status (label, position, is_closed)
where v.slug = 'solar-exit';

update public.accounts a
set status_id = s.id
from public.statuses s
join public.verticals v on v.id = s.vertical_id
where v.slug = 'solar-exit'
  and s.label = 'New'
  and a.vertical_id = v.id
  and a.status_id is null;

delete from public.form_fields
where vertical_id in (select id from public.verticals where slug = 'solar-exit');

delete from public.form_sections
where vertical_id in (select id from public.verticals where slug = 'solar-exit');

with sections as (
  insert into public.form_sections (organization_id, vertical_id, title, position)
  select v.organization_id, v.id, section.title, section.position
  from public.verticals v
  cross join (
    values
      ('Customer', 0),
      ('Property', 1),
      ('Contract and installation', 2),
      ('Financing', 3),
      ('Utility and system', 4),
      ('Documents and home sale', 5),
      ('Sales process', 6),
      ('Financial impact', 7)
  ) as section (title, position)
  where v.slug = 'solar-exit'
  returning id, organization_id, vertical_id, title
)
insert into public.form_fields (
  organization_id, vertical_id, section_id, key, label, field_type, required, multiple, on_draft, options, position
)
select
  sections.organization_id,
  sections.vertical_id,
  sections.id,
  field.key,
  field.label,
  field.field_type::public.field_type,
  field.required,
  field.multiple,
  field.on_draft,
  field.options,
  field.position
from sections
join (
  values
    ('Customer', 'first_name', 'First name', 'text', true, false, true, '[]'::jsonb, 0),
    ('Customer', 'last_name', 'Last name', 'text', true, false, true, '[]'::jsonb, 1),
    ('Customer', 'email', 'Email', 'email', false, false, true, '[]'::jsonb, 2),
    ('Customer', 'phone_number', 'Phone number', 'phone', false, false, true, '[]'::jsonb, 3),
    ('Customer', 'address', 'Address', 'text', false, false, true, '[]'::jsonb, 4),
    ('Customer', 'city', 'City', 'text', false, false, true, '[]'::jsonb, 5),
    ('Customer', 'state', 'State', 'text', false, false, true, '[]'::jsonb, 6),
    ('Customer', 'zip_code', 'ZIP code', 'text', false, false, true, '[]'::jsonb, 7),
    ('Customer', 'country', 'Country', 'text', false, false, true, '[]'::jsonb, 8),
    ('Customer', 'notes', 'Notes', 'textarea', false, false, true, '[]'::jsonb, 9),
    ('Customer', 'resolution_specialist', 'Resolution specialist', 'select', false, false, true, '["Ahmad Mourad","Alex Zblewski","Alexander McDorman","Anthony \"Ant\" Delagarza","Austin Gibson","Brian Tarr","Bryan Versino","Bryton Calson","Christian Lopez","Dana Mulvany","Daniel Desjardin","David Stevens","Delmy Barahona","Derrick Clark","Dylan Villeneuve","Ellsworth Corum III","Eric Edwards","Estefanie Lopez","Fabricio Goyetche","Gabe Urrutia","Garrett Marks","Haley Clements","Ignacio Jimenez","Jason Holland","Jayden Manalese","Jimmy Slemboski","Jose Roldan","Logan Harris","Madeline Valetine","Marco De La Garza","Marco Rodriguez","Mattie Kidd","Mckay Erikson","Michael Wroth","Noel Ramirez","Palu Fungavaka","Richard Marin","Rick Smith","Sultan Mourad","Víctor Diaz Hernandez","Vistoria Gardner","Zahraa Fardos","Zian","Zian Saenz","Kevin Harris"]'::jsonb, 10),
    ('Customer', 'intake_specialist', 'Intake specialist', 'select', false, false, true, '["Jared Latimer","Dana Mulvany","David Stevens","Jose Roldan","Victoria Gardner","Tyler Griffith","Cindy Alarcon Moreno","Zeker Llc","Douglas Odekirk"]'::jsonb, 11),
    ('Property', 'property_type', 'Property type', 'select', false, false, false, '["Single Family","Townhome","Condo","Manufactured home"]'::jsonb, 0),
    ('Property', 'sole_owner', 'Are you the sole owner of the property?', 'select', false, false, false, '["Yes","No"]'::jsonb, 1),
    ('Property', 'primary_reason_for_calling', 'Primary reason for consultation', 'text', false, false, false, '[]'::jsonb, 2),
    ('Contract and installation', 'solar_company', 'Solar company', 'text', false, false, false, '[]'::jsonb, 0),
    ('Contract and installation', 'original_contract_date', 'Original contract date', 'date', false, false, false, '[]'::jsonb, 1),
    ('Contract and installation', 'install_date', 'Install date', 'date', false, false, false, '[]'::jsonb, 2),
    ('Contract and installation', 'installation_status', 'Installation status', 'select', false, false, false, '["Not Installed","Partially Installed","Fully Installed","Not Activated","Fully Activated"]'::jsonb, 3),
    ('Contract and installation', 'installer_out_of_business', 'Installer out of business', 'select', false, false, false, '["Yes","No"]'::jsonb, 4),
    ('Financing', 'loanfinancing_company', 'Loan/financing company', 'text', false, false, false, '[]'::jsonb, 0),
    ('Financing', 'finance_company_out_of_business', 'Finance company out of business?', 'select', false, false, false, '["Yes","No","Not Sure"]'::jsonb, 1),
    ('Financing', 'contract_type', 'Contract type', 'select', false, false, false, '["Loan","PPA","Lease"]'::jsonb, 2),
    ('Financing', 'length_of_agreement_years', 'Length of agreement (years)', 'number', false, false, false, '[]'::jsonb, 3),
    ('Financing', 'total_contract_value_paid', 'Total original contract value', 'number', false, false, false, '[]'::jsonb, 4),
    ('Financing', 'remaining_loan_balance', 'Remaining loan balance', 'number', false, false, false, '[]'::jsonb, 5),
    ('Financing', 'promised_tax_credit', 'Were you promised a tax credit?', 'select', false, false, false, '["Yes","No"]'::jsonb, 6),
    ('Financing', 'did_you_get_the_tax_credit_explain', 'Did you get the tax credit? Explain', 'textarea', false, false, false, '[]'::jsonb, 7),
    ('Utility and system', 'told_bill_would_be_lower', 'Told your utility bill would be lower than it is?', 'select', false, false, false, '["Yes","No"]'::jsonb, 0),
    ('Utility and system', 'combined_cost_increased', 'Has your combined solar + utility cost increased?', 'select', false, false, false, '["None","Yes, Significantly","Yes, Slightly","No, about the same","No, decreased"]'::jsonb, 1),
    ('Utility and system', 'expected_bill_actual_bill', 'Expected utility bill (from electric company)', 'text', false, false, false, '[]'::jsonb, 2),
    ('Utility and system', 'remaining_utility_bill_from_electric_company', 'Remaining utility bill (from electric company)', 'text', false, false, false, '[]'::jsonb, 3),
    ('Utility and system', 'original_monthly_payment', 'Original monthly solar payment', 'text', false, false, false, '[]'::jsonb, 4),
    ('Utility and system', 'current_monthly_payment', 'Current monthly solar payment', 'text', false, false, false, '[]'::jsonb, 5),
    ('Utility and system', 'solar_system_size_kw', 'Solar system size (kW)', 'text', false, false, false, '[]'::jsonb, 6),
    ('Utility and system', 'escalator_ppa', 'Escalator (PPA)', 'text', false, false, false, '[]'::jsonb, 7),
    ('Utility and system', 'system_working_today', 'Is your system working today?', 'select', false, false, false, '["Yes","No","Not Sure"]'::jsonb, 8),
    ('Utility and system', 'were_there_any_installation_problems', 'Were there any installation problems? Explain', 'textarea', false, false, false, '[]'::jsonb, 9),
    ('Utility and system', 'have_you_had_system_performance_issues', 'Have you had system performance issues? Explain', 'textarea', false, false, false, '[]'::jsonb, 10),
    ('Documents and home sale', 'where_documents_signed', 'Where were the documents signed', 'select', false, false, false, '["At clients home (door-to-door)","in office/business","not sure"]'::jsonb, 0),
    ('Documents and home sale', 'signed_on_device', 'Did you sign the contract on your device or was it signed on the sales rep''s device?', 'text', false, false, false, '[]'::jsonb, 1),
    ('Documents and home sale', 'three_day_cancel', 'Did you receive a 3 day right to cancel letter?', 'select', false, false, false, '["Yes","No"]'::jsonb, 2),
    ('Documents and home sale', 'received_document_copies', 'Did you receive copies of all documents you signed?', 'select', false, false, false, '["Yes","No"]'::jsonb, 3),
    ('Documents and home sale', 'customer_service_issues', 'Did you experience any customer service issues? Explain', 'textarea', false, false, false, '[]'::jsonb, 4),
    ('Documents and home sale', 'filed_complaints', 'Have you filed any complaints?', 'select', false, true, false, '[]'::jsonb, 5),
    ('Documents and home sale', 'selling_home', 'Are you selling or attempting to sell your home?', 'select', false, false, false, '["Not right now","Yes","No"]'::jsonb, 6),
    ('Documents and home sale', 'sale_of_home_issues', 'Has solar agreement caused issues with sale of home?', 'select', false, false, false, '["Yes","No","NA"]'::jsonb, 7),
    ('Documents and home sale', 'ucc_filed', 'Was a UCC financing statement filed?', 'select', false, false, false, '["Yes","No","Not Sure"]'::jsonb, 8),
    ('Sales process', 'first_contact', 'How did the solar company first contact you?', 'select', false, true, false, '[]'::jsonb, 0),
    ('Sales process', 'presentation_place', 'Where did the main sales presentation take place?', 'select', false, false, false, '["At my home","At their office/sales center","Online/Virtual meeting","Other location","Unsure"]'::jsonb, 1),
    ('Sales process', 'presentation_length', 'How long did the presentation last?', 'text', false, false, false, '[]'::jsonb, 2),
    ('Sales process', 'high_pressure', 'Did the sales person use high pressure sales tactics?', 'select', false, true, false, '[]'::jsonb, 3),
    ('Sales process', 'promises_made_by_sales_rep', 'Promises made by sales rep', 'select', false, true, false, '[]'::jsonb, 4),
    ('Sales process', 'felt_misled', 'Did you feel misled by the sales person?', 'select', false, false, false, '["Yes","No","Not Sure"]'::jsonb, 5),
    ('Sales process', 'other_promises', 'Other promises later discovered to be untrue?', 'textarea', false, false, false, '[]'::jsonb, 6),
    ('Sales process', 'credit_check', 'Was a credit check run?', 'select', false, false, false, '["Yes","No","Not Sure"]'::jsonb, 7),
    ('Financial impact', 'financial_difficulty', 'Has solar panel contract caused financial difficulty?', 'select', false, true, false, '[]'::jsonb, 0),
    ('Financial impact', 'current_on_payment', 'Are you current on your solar payment?', 'select', false, false, false, '["Yes","No","Not Sure"]'::jsonb, 1),
    ('Financial impact', 'should_cancel', 'Do you feel your solar contract should be cancelled? Explain', 'textarea', false, false, false, '[]'::jsonb, 2),
    ('Financial impact', 'qualifying_income', 'What was your income when you qualified for solar?', 'number', false, false, false, '[]'::jsonb, 3),
    ('Financial impact', 'customer_age', 'Customer age', 'number', false, false, false, '[]'::jsonb, 4),
    ('Financial impact', 'encouraged_to_overstate_income', 'Were you encouraged to overstate your income when applying for financing for the solar system by the sales rep?', 'textarea', false, false, false, '[]'::jsonb, 5),
    ('Financial impact', 'overstate_income_answer', 'If yes, pick the most applicable answer.', 'select', false, false, false, '["The rep told me what to put down.","They told me to round up so it was higher","The rep filled in my income and did the application"]'::jsonb, 6),
    ('Financial impact', 'price', 'Resolution price', 'number', false, false, false, '[]'::jsonb, 7)
) as field (section_title, key, label, field_type, required, multiple, on_draft, options, position)
  on field.section_title = sections.title;
