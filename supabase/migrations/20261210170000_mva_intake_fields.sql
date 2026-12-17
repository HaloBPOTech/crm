-- Copy the MVA intake form (ourFormSchema) onto the MVA Intake vertical.
-- Commented-out intake fields stay out. Yes/No questions are selects so No is a valid answer.

do $$
declare
  vertical uuid;
  org uuid;
begin
  select id, organization_id into vertical, org
  from public.verticals
  where name = 'MVA Intake';

  if vertical is null then
    raise exception 'MVA Intake vertical not found';
  end if;

  if exists (
    select 1 from public.form_fields where vertical_id = vertical
  ) then
    raise exception 'MVA Intake already has form fields';
  end if;

  delete from public.form_sections section
  where section.vertical_id = vertical
    and section.title = 'Contact'
    and not exists (
      select 1 from public.form_fields field where field.section_id = section.id
    );

  create temporary table mva_field_seed (
    section_title text not null,
    section_position integer not null,
    field_key text not null,
    label text not null,
    field_type public.field_type not null,
    required boolean not null,
    options jsonb not null,
    position integer not null
  ) on commit drop;

  insert into mva_field_seed (
    section_title, section_position, field_key, label, field_type, required, options, position
  ) values
    ('Claimant', 0, 'full_name', 'Full Name', 'text', true, '[]', 0),
    ('Claimant', 0, 'phone', 'Phone', 'phone', true, '[]', 1),
    ('Claimant', 0, 'alternate_phone', 'Alternate Phone', 'phone', false, '[]', 2),
    ('Claimant', 0, 'email', 'Email', 'email', true, '[]', 3),
    ('Claimant', 0, 'best_contact_time', 'Best Contact Time', 'select', true, '["Mornings","Afternoons","Evenings","Weekends Only","Anytime"]', 4),
    ('Claimant', 0, 'best_contact_method', 'Best Contact Method', 'select', true, '["Email","Phone Call","Physical Mail","Text Message","No Preference"]', 5),
    ('Claimant', 0, 'gender', 'Gender', 'select', true, '["Male","Female","Not Specified"]', 6),
    ('Claimant', 0, 'address', 'Address', 'text', true, '[]', 7),
    ('Claimant', 0, 'city', 'City', 'text', true, '[]', 8),
    ('Claimant', 0, 'state', 'State', 'text', true, '[]', 9),
    ('Claimant', 0, 'county', 'County', 'text', false, '[]', 10),
    ('Claimant', 0, 'zip', 'Zip', 'text', true, '[]', 11),
    ('Claimant', 0, 'date_of_birth', 'Date Of Birth', 'date', true, '[]', 12),
    ('Claimant', 0, 'fiduciary_party_relationship', 'Fiduciary Party Relationship', 'select', true, '["Power of Attorney","Executor/Executrix","Parent of a Minor","Court Appointed Guardian","Spouse","Trustee","Court Appointed Conservator","Child of Deceased (without spouse)"]', 13),

    ('Injured Party', 1, 'same_as_claimant', 'Same As Claimant', 'select', true, '["Yes","No"]', 0),
    ('Injured Party', 1, 'injured_party_full_name', 'Injured Party Full Name', 'text', true, '[]', 1),
    ('Injured Party', 1, 'injured_party_phone', 'Injured Party Phone', 'phone', false, '[]', 2),
    ('Injured Party', 1, 'injured_party_alternate_phone', 'Injured Party Alternate Phone', 'phone', false, '[]', 3),
    ('Injured Party', 1, 'injured_party_email', 'Injured Party Email', 'email', false, '[]', 4),
    ('Injured Party', 1, 'injured_party_best_contact_time', 'Injured Party Best Contact Time', 'select', false, '["Mornings","Afternoons","Evenings","Weekends Only","Anytime"]', 5),
    ('Injured Party', 1, 'injured_party_best_contact_method', 'Injured Party Best Contact Method', 'select', false, '["Email","Phone Call","Physical Mail","Text Message","No Preference"]', 6),
    ('Injured Party', 1, 'injured_party_gender', 'Injured Party Gender', 'text', false, '[]', 7),
    ('Injured Party', 1, 'injured_party_address', 'Injured Party Address', 'text', false, '[]', 8),
    ('Injured Party', 1, 'injured_party_city', 'Injured Party City', 'text', false, '[]', 9),
    ('Injured Party', 1, 'injured_party_state', 'Injured Party State', 'text', false, '[]', 10),
    ('Injured Party', 1, 'injured_party_county', 'Injured Party County', 'text', false, '[]', 11),
    ('Injured Party', 1, 'injured_party_zip', 'Injured Party Zip', 'text', false, '[]', 12),
    ('Injured Party', 1, 'injured_party_date_of_birth', 'Injured Party Date Of Birth', 'date', false, '[]', 13),
    ('Injured Party', 1, 'injured_party_date_of_death', 'Injured Party Date Of Death', 'date', false, '[]', 14),
    ('Injured Party', 1, 'injured_party_cause_of_death', 'Injured Party Cause Of Death', 'select', false, '["none","Alzheimer''s Disease","Cardiovascular Disease (Heart Disease)","Cancer","Diabetes","HIV/AIDS","Hypertension (High Blood Pressure)","Influenza or Pneumonia","Kidney Disease","Liver Disease","Obesity Related Complications","Parkinson''s Disease","Respiratory Disease","Septicemia (Blood Poisoning)","Stroke","Accident (Unintentional Injuries)","Drug Overdose","Homicide","Suicide","Other","Unspecified","Unknown"]', 15),

    ('Insurance & Accident Details', 2, 'incident_state', 'Incident State', 'select', true, '["AL","AK","AZ","AR","CA","CO","CT","DE","FL","GA","HI","ID","IL","IN","IA","KS","KY","LA","ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT","VA","WA","WV","WI","WY","DC"]', 0),
    ('Insurance & Accident Details', 2, 'incident_date', 'Incident Date', 'date', true, '[]', 1),
    ('Insurance & Accident Details', 2, 'incident_city', 'Incident City', 'text', true, '[]', 2),
    ('Insurance & Accident Details', 2, 'incident_county', 'Incident County', 'text', false, '[]', 3),
    ('Insurance & Accident Details', 2, 'incident_position', 'Incident Position', 'select', true, '["Driver","Passenger","Pedestrian"]', 4),
    ('Insurance & Accident Details', 2, 'injury', 'Injury', 'select', true, '["Amputation","Bruising","Coma","Compound Bone Fractures","Death","Dislocations and Other Significant Soft Tissue Injuries","Internal Organ Damage","Lacrations, Facial Injuries, and Dental Trauma","Major Bone Breaks","Mild Sprains","Multiple Bone Fractures","Neck and Back Injuries (Whiplash and Herniated Discs)","Pain","Psychological Trauma and Stress-Related Disorders","Severe Burns","Severe Sprains","Spinal Cord Injury","Swelling","Traumatic Brain Injury","Other"]', 5),
    ('Insurance & Accident Details', 2, 'other_injury', 'Other Injury', 'text', false, '[]', 6),
    ('Insurance & Accident Details', 2, 'commercial_party_involved', 'Commercial Party Involved', 'select', true, '["Yes","No"]', 7),
    ('Insurance & Accident Details', 2, 'motor_vehicle_accident_type', 'Motor Vehicle Accident Type', 'select', true, '["Rear end collision","Failure to yield","Failure to obey signal","Severe or moderate impact accident","Vehicle versus pedestrian","Hit and run","Low impact collision","None"]', 8),
    ('Insurance & Accident Details', 2, 'documentation', 'Has documentation', 'select', true, '["Yes","No"]', 9),
    ('Insurance & Accident Details', 2, 'insurance_claim', 'Insurance Claim', 'select', true, '["Yes","No"]', 10),
    ('Insurance & Accident Details', 2, 'previous_representation', 'Previous Representation', 'select', true, '["Yes","No"]', 11),
    ('Insurance & Accident Details', 2, 'drivers_license_number', 'Drivers License Number', 'text', false, '[]', 12),
    ('Insurance & Accident Details', 2, 'license_plate_number', 'License Plate Number', 'text', false, '[]', 13),
    ('Insurance & Accident Details', 2, 'police_report_filed', 'Police Report Filed', 'select', false, '["Yes","No"]', 14),
    ('Insurance & Accident Details', 2, 'police_department_name', 'Police Department Name', 'text', false, '[]', 15),
    ('Insurance & Accident Details', 2, 'police_report_number', 'Police Report Number', 'text', false, '[]', 16),
    ('Insurance & Accident Details', 2, 'emergency_transport', 'Emergency Transport', 'select', true, '["Yes","No"]', 17),
    ('Insurance & Accident Details', 2, 'occupation', 'Occupation', 'select', true, '["Accountant","Architect","Artist","Attorney","Auto Mechanic","Baker","Barber","Bar Tender","Bus Driver","Carpenter","Chef","Civil Engineer","Construction Worker","Customer Service Representative","Dentist","Disabled","Doctor","Electrician","Executive","Farmer","Finance","Firefighter","Flight Attendant","Graphic Designer","Hairdresser","Interior Designer","IT Specialist","Janitor","Journalist","Law Enforcement Officer","Lawyer","Librarian","Machinist","Manager","Marketing Specialist","Mechanic","Military","Musician","Nurse","Painter","Phamacist","Photographer","Pilot","Plumber","Police Officer","Professor","Receptionist","Retail","Retired","Sales","Scientist","Software Developer","Student","Teacher","Truck Driver","Unemployed","Veterinarian","Waiter","Waitress","Writer","Other"]', 18),
    ('Insurance & Accident Details', 2, 'missed_work', 'Missed Work', 'select', true, '["Yes","No"]', 19),
    ('Insurance & Accident Details', 2, 'accident_description', 'Accident Description', 'textarea', true, '[]', 20),
    ('Insurance & Accident Details', 2, 'notes', 'Notes', 'textarea', false, '[]', 21),

    ('Treatment Details', 3, 'treatment', 'Treatment', 'select', true, '["Emergency Room","Hospitalized","Surgery","Therapy","Primary Doctor","Urgent Care","Willing to undergo treatment","None","Other"]', 0),
    ('Treatment Details', 3, 'other_treatment', 'Other Treatment', 'text', false, '[]', 1),
    ('Treatment Details', 3, 'treatment_date', 'Treatment Date', 'date', false, '[]', 2),
    ('Treatment Details', 3, 'treatment_count', 'Treatment Count', 'number', false, '[]', 3),
    ('Treatment Details', 3, 'treatment_doctor', 'Treatment Doctor', 'text', false, '[]', 4),
    ('Treatment Details', 3, 'treatment_facility_name', 'Treatment Facility Name', 'text', false, '[]', 5),
    ('Treatment Details', 3, 'treatment_facility_address', 'Treatment Facility Address', 'text', false, '[]', 6),

    ('Injured Party Details', 4, 'has_attorney', 'Has attorney', 'select', true, '["Yes","No"]', 0),
    ('Injured Party Details', 4, 'willing_to_change_attorney', 'Willing to change attorney', 'select', false, '["Yes","No"]', 1),
    ('Injured Party Details', 4, 'accepted_a_settlement', 'Accepted a settlement', 'select', true, '["Yes","No"]', 2),
    ('Injured Party Details', 4, 'cited', 'Cited', 'select', true, '["Yes","No"]', 3),
    ('Injured Party Details', 4, 'claimant_coverage', 'Claimant Coverage', 'select', true, '["Yes","No","Unkown"]', 4),
    ('Injured Party Details', 4, 'auto_insurance_provider', 'Auto Insurance Provider', 'text', false, '[]', 5),
    ('Injured Party Details', 4, 'auto_insurance_policy_number', 'Auto Insurance Policy Number', 'text', false, '[]', 6),
    ('Injured Party Details', 4, 'health_insurance_provider', 'Health Insurance Provider', 'text', false, '[]', 7),
    ('Injured Party Details', 4, 'health_insurance_policy_number', 'Health Insurance Policy Number', 'text', false, '[]', 8),

    ('At Fault Party Details', 5, 'at_fault_party_name', 'At Fault Party Name', 'text', false, '[]', 0),
    ('At Fault Party Details', 5, 'at_fault_party_license_plate_number', 'At Fault Party License Plate Number', 'text', false, '[]', 1),
    ('At Fault Party Details', 5, 'at_fault_party_auto_insurance_provider', 'At Fault Party Auto Insurance Provider', 'text', false, '[]', 2),
    ('At Fault Party Details', 5, 'at_fault_party_auto_insurance_policy_number', 'At Fault Party Auto Insurance Policy Number', 'text', false, '[]', 3),
    ('At Fault Party Details', 5, 'at_fault_party_coverage', 'At Fault Party Coverage', 'select', false, '["Yes","No"]', 4),
    ('At Fault Party Details', 5, 'at_fault_party_cited', 'At Fault Party Cited', 'text', false, '[]', 5),

    ('Emergency Contact', 6, 'emergency_name', 'Emergency Name', 'text', false, '[]', 0),
    ('Emergency Contact', 6, 'emergency_phone', 'Emergency Phone', 'phone', false, '[]', 1),
    ('Emergency Contact', 6, 'emergency_email', 'Emergency Email', 'email', false, '[]', 2),
    ('Emergency Contact', 6, 'emergency_party_relationship', 'Emergency Party Relationship', 'select', false, '["Spouse","Sibling","Child","Parent","Other","Unknown"]', 3);

  insert into public.form_sections (organization_id, vertical_id, title, position)
  select distinct org, vertical, section_title, section_position
  from mva_field_seed
  order by section_position;

  insert into public.form_fields (
    organization_id,
    vertical_id,
    section_id,
    key,
    label,
    field_type,
    required,
    multiple,
    on_draft,
    draft_required,
    options,
    position
  )
  select
    org,
    vertical,
    section.id,
    seed.field_key,
    seed.label,
    seed.field_type,
    seed.required,
    false,
    false,
    false,
    seed.options,
    seed.position
  from mva_field_seed seed
  join public.form_sections section
    on section.vertical_id = vertical
   and section.title = seed.section_title;
end $$;
