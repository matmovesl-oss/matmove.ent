-- Replace the original Careers leadership vacancies with MatMove's agreed
-- results-focused Lead roles. Historical applications remain attached to the
-- original vacancy rows; those rows are closed rather than renamed.

begin;

update public.matmove_career_vacancies
set status = 'closed',
    closing_at = coalesce(closing_at, now()),
    updated_at = now()
where slug in ('product-lead', 'marketing-lead', 'sales-lead')
  and status = 'open';

insert into public.matmove_career_vacancies (
  title, slug, location, employment_type, summary, description,
  responsibilities, qualifications, preferred_qualifications,
  salary_note, status, published_at, created_at, updated_at
)
values
(
  'Business Operations & Customer Experience Lead',
  'business-operations-customer-experience-lead',
  'Freetown, Sierra Leone',
  'Full-time',
  'Own day-to-day service reliability across MatMove rides, merchant orders and customer support.',
  'MatMove is looking for a hands-on Business Operations & Customer Experience Lead to help deliver reliable day-to-day services across our mobility, merchant and other customer-facing services. You will coordinate service operations, work directly with drivers and merchants, resolve customer escalations and use operational records to improve completion, reliability and customer trust. This is a field-oriented role based in Freetown, with a strong focus on measurable service outcomes rather than simply supervising activity. Shortlisted candidates may be asked to complete a practical, role-specific assessment.',
  array[
    'Coordinate daily ride, merchant-order and customer-service operations, following requests through to resolution.',
    'Work directly with drivers and merchants to improve onboarding, availability, service quality and fulfilment.',
    'Monitor cancellations, delays, unresolved complaints, failed or pending payment issues and other operational exceptions; escalate financial issues through the proper controls.',
    'Handle customer escalations with clear communication, timely follow-up and documented outcomes.',
    'Identify recurring service problems and introduce practical procedures that improve reliability and customer experience.',
    'Prepare clear weekly reports on completed services, active drivers and merchants, cancellations, complaints and improvement actions.'
  ],
  array[
    'Demonstrated experience in operations, customer experience, logistics, transport, fleet coordination, call-centre service or a related hands-on role.',
    'Evidence of personally resolving operational or customer problems and improving measurable service outcomes.',
    'Strong organisation, prioritisation, communication and people-coordination skills.',
    'Comfortable using digital tools, spreadsheets and operational dashboards to track work and report results.',
    'Able to work in the field in Freetown and respond calmly when several issues need attention.'
  ],
  array[
    'Experience in mobility, ride-hailing, delivery, fintech, hospitality, customer support or marketplace businesses.',
    'Experience coordinating drivers, field teams, merchants or service partners.'
  ],
  'Compensation will be discussed with shortlisted candidates.',
  'open', now(), now(), now()
),
(
  'Business Development & Partnerships Lead',
  'business-development-partnerships-lead',
  'Freetown, Sierra Leone',
  'Full-time',
  'Build and activate commercial partnerships that bring businesses, customers and recurring revenue to MatMove.',
  'MatMove is looking for a commercially driven Business Development & Partnerships Lead to build relationships that turn into active business and measurable revenue. You will identify and approach prospective merchants, hotels, restaurants, retailers, institutions and corporate clients; present MatMove solutions; negotiate suitable partnerships; and stay involved until partners are onboarded and using the platform. This is a hands-on role based in Freetown, with opportunities to develop partnerships across Sierra Leone. Shortlisted candidates may be asked to complete a practical, role-specific assessment.',
  array[
    'Identify, approach and qualify prospective merchants, hotels, restaurants, retailers, institutions and corporate clients.',
    'Present relevant MatMove services and develop partnership proposals that address each organisation’s needs.',
    'Negotiate commercial arrangements and convert qualified opportunities into signed, active partnerships.',
    'Maintain an organised prospect and partner pipeline, with consistent follow-up and accurate activity records.',
    'Work with Operations to onboard partners and resolve activation issues so agreements result in real platform usage.',
    'Track signed partnerships, activated accounts, partner activity and revenue; provide clear weekly pipeline and results reports.'
  ],
  array[
    'Demonstrated experience in business development, B2B sales, partnerships, account management or commercial growth.',
    'Evidence of personally sourcing opportunities and converting them into customers, partners or revenue.',
    'Strong prospecting, presentation, negotiation, relationship-building and follow-up skills.',
    'Able to prepare clear proposals, maintain a sales pipeline and work to measurable commercial targets.',
    'Confident engaging business owners and decision-makers and representing MatMove professionally.'
  ],
  array[
    'Experience with hospitality, retail, transport, logistics, fintech, payments or technology businesses.',
    'Established business relationships in Freetown or other parts of Sierra Leone.'
  ],
  'Compensation will be discussed with shortlisted candidates.',
  'open', now(), now(), now()
),
(
  'Marketing & Customer Growth Lead',
  'marketing-customer-growth-lead',
  'Freetown, Sierra Leone',
  'Full-time',
  'Turn MatMove’s visibility into active customers, first transactions and repeat use.',
  'MatMove is looking for a practical, results-focused Marketing & Customer Growth Lead to make the brand visible, trusted and used. You will plan and run digital and field campaigns, explain MatMove services to potential customers, coordinate community and referral activity, and measure which campaigns lead to registrations, completed rides, merchant purchases and repeat use. This is a hands-on role based in Freetown, combining creative marketing with direct customer acquisition and measurable growth. Shortlisted candidates may be asked to complete a practical, role-specific assessment.',
  array[
    'Plan and execute customer-acquisition campaigns across social media, digital channels, communities and field activations.',
    'Create clear, consistent marketing messages that explain MatMove services and encourage customers to take their first action.',
    'Coordinate promotional activities, referral campaigns, local ambassadors and customer demonstrations.',
    'Work with Operations and Business Development to support driver, merchant and customer activation campaigns.',
    'Manage campaign budgets responsibly and track reach, enquiries, registrations, first transactions, repeat usage and campaign costs.',
    'Use campaign results and customer feedback to improve targeting, messaging, conversion and retention; report outcomes weekly.'
  ],
  array[
    'Demonstrated experience in marketing, communications, customer acquisition, growth campaigns or a related practical role.',
    'Evidence of campaigns or activities that generated measurable customers, sales, leads or repeat engagement.',
    'Strong writing, content planning, communication and campaign-coordination skills.',
    'Able to use social media and digital tools, organise field activities and interpret basic campaign performance data.',
    'Understands the difference between online attention and customers who actually use and pay for a service.'
  ],
  array[
    'Experience promoting technology, mobility, delivery, financial services, consumer or marketplace businesses.',
    'Practical experience with social media advertising, community marketing, referrals, events or local brand activation in Sierra Leone.'
  ],
  'Compensation will be discussed with shortlisted candidates.',
  'open', now(), now(), now()
)
on conflict (slug) do nothing;

commit;
