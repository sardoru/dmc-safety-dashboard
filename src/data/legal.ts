/**
 * Canonical Legal Framework, Terms of Use, Privacy Policy, Disclaimers,
 * Indemnification, and Operator Protections for the Core Downtown Memphis
 * Safety Dashboard (901 Safety).
 *
 * Bump `LEGAL_TERMS_VERSION` whenever material changes require existing
 * members to review and re-accept the updated terms on their next sign-in.
 */

export const LEGAL_TERMS_VERSION = '2026-12-05';
export const LEGAL_EFFECTIVE_DATE = 'December 5, 2026';
export const PLATFORM_NAME = 'Core Downtown Memphis Safety Dashboard (901 Safety)';

export interface LegalPillar {
  id: 'terms' | 'privacy' | 'disclaimer' | 'indemnification';
  title: string;
  summary: string;
  href: string;
}

/** At-a-glance Platform Legal Framework pillars. */
export const LEGAL_FRAMEWORK_PILLARS: LegalPillar[] = [
  {
    id: 'terms',
    title: 'Terms of Use',
    summary:
      'Invite-only access for authorized Downtown Memphis business operators, public-safety officers, and invited city/public agencies. Users agree the feed is for personal, non-commercial monitoring only, with no guarantee of uptime or accuracy. Continual use constitutes binding agreement.',
    href: '#terms',
  },
  {
    id: 'privacy',
    title: 'Privacy Policy',
    summary:
      'The site collects standard server logs and account/report details submitted by invited users, but does not record or store live listener audio streams; listener IP addresses are not tracked for identification.',
    href: '#privacy',
  },
  {
    id: 'disclaimer',
    title: 'Disclaimer',
    summary:
      'Not affiliated with any law enforcement or government agency and not an official dispatch channel. Content is unvetted and unofficial; scanner transmissions may be delayed or omitted, strictly prohibiting reliance for emergency response or personal safety.',
    href: '#disclaimer',
  },
  {
    id: 'indemnification',
    title: 'Indemnification',
    summary:
      'Users agree to defend, indemnify, and hold the site operator completely harmless from any legal claims, damages, losses, or liabilities arising from their use of the platform or reliance on scanner audio or incident reports.',
    href: '#indemnification',
  },
];

export interface LegalSection {
  id: string;
  number: string;
  title: string;
  shortTitle: string;
  callout?: string;
  paragraphs: string[];
  bullets?: string[];
}

export const LEGAL_SECTIONS: LegalSection[] = [
  {
    id: 'access',
    number: '01',
    title: 'Invite-Only Access, Eligibility & Continual-Use Agreement',
    shortTitle: 'Invite-Only Access',
    callout:
      'Continual use of this platform constitutes your ongoing, legally binding agreement to all rules, terms, conditions, disclaimers, and policies set forth on this page.',
    paragraphs: [
      `Access to the authenticated areas of the ${PLATFORM_NAME} ("Platform," "Site," or "Service") is strictly password-gated, authentication-protected, and invite-only. Membership is extended exclusively on an invitation or administrator-approved basis to verified Downtown Memphis business operators, designated Downtown public-safety officers, and authorized city or public-safety agency personnel.`,
      'By creating an account, redeeming an access code, signing in, listening to any audio feed, viewing incident reports, or continuing to access or use any portion of the Platform, you represent that you are an authorized invitee and you unconditionally agree to be bound by these Terms of Use, our Privacy Policy, our Emergency and Scanner Disclaimers, and our Indemnification and Limitation of Liability provisions (collectively, the "Legal Terms").',
      'If you do not agree to every provision of these Legal Terms, you are not authorized to access or use the Platform and must immediately sign out and discontinue all use. Continual use of the Platform following any update or modification to these Legal Terms constitutes your irrevocable acceptance of the revised terms.',
    ],
    bullets: [
      'Credentials, magic links, passwords, passkeys, wall-display keys, and access codes are personal to the invited recipient or designated business location and may not be shared, transferred, sublicensed, or published to unauthorized parties.',
      'The site operator ("Operator") reserves the absolute right, in its sole discretion and without prior notice or liability, to approve, deny, suspend, revoke, or terminate any user account, invite, or access code at any time and for any reason.',
      'Authorized agency or officer participation in this Platform is voluntary and does not convert this privately operated community dashboard into a government system or official agency channel.',
    ],
  },
  {
    id: 'non-affiliation',
    number: '02',
    title: 'No Government or Law Enforcement Affiliation; Not an Official Dispatch Channel',
    shortTitle: 'Non-Affiliation',
    callout:
      'This website is NOT affiliated with any law enforcement agency, police department, sheriff’s office, fire department, EMS provider, or city/county/state/federal government agency, and is NOT an official dispatch channel.',
    paragraphs: [
      'The Platform is an independent, community-oriented situational awareness tool operated privately for invited Downtown Memphis stakeholders. It is NOT affiliated with, endorsed by, sponsored by, authorized by, or operated on behalf of the Memphis Police Department (MPD), the Shelby County Sheriff’s Office (SCSO), the Memphis Fire Department, any 911 Public Safety Answering Point (PSAP), the City of Memphis, Shelby County, or any other law enforcement, emergency, or government agency.',
      'References to municipal open data (such as publicly released MPD incident datasets), public safety radio scanner channels, or Downtown Memphis boundaries are strictly descriptive and informational. Inclusion of such feeds or public records does not imply any official partnership, endorsement, dispatch authority, or obligation to respond.',
      'Filing an incident report, submitting a Lookout (BOLO) sighting, or using the automated voice interviewer on this Platform DOES NOT constitute filing an official police report, DOES NOT contact 911, and DOES NOT dispatch police, fire, or emergency medical services.',
    ],
  },
  {
    id: 'disclaimer',
    number: '03',
    title: 'Emergency Disclaimer & Scanner Audio Limitations',
    shortTitle: 'Emergency & Scanner Disclaimer',
    callout:
      'NOT FOR EMERGENCY USE. If anyone is in danger or you witness a crime or medical emergency in progress, CALL 911 IMMEDIATELY. Never rely on this Platform or scanner audio for personal safety or emergency response.',
    paragraphs: [
      'All content on this Platform — including live police/public-safety radio scanner audio streams, automated audio snippets, AI-generated transcripts, community-submitted incident reports, map markers, Lookout (BOLO) entries, and spoken alerts — is UNVETTED and UNOFFICIAL.',
      'Scanner audio and radio-derived incident reports carry NO guarantee of timeliness, accuracy, availability, continuity, or completeness. Radio transmissions may be encrypted, delayed, buffered, interrupted, degraded by static, mis-transcribed by automated speech recognition, mis-geocoded, filtered, or completely omitted from the broadcast.',
      'Because critical life-safety details may be delayed, inaccurate, or omitted entirely, this feed and Platform are STRICTLY PROHIBITED from being relied upon for emergency response, personal safety, physical security decisions, medical response, or dispatch operations. This Platform is intended solely to allow the invited community to monitor surrounding incident reports for general situational awareness.',
    ],
    bullets: [
      'No Guarantee of Timeliness or Completeness: Audio streams and dashboard updates experience inherent network, relay, and processing delays and may go offline without warning.',
      'Unverified & Automated Content: Community reports reflect unverified user observations; automated transcriptions and AI summaries may contain errors, omissions, or misinterpretations.',
      'No Duty to Monitor or Respond: The Operator does not guarantee that any report will be viewed, verified, acted upon, or answered by any officer, security personnel, or third party.',
    ],
  },
  {
    id: 'terms',
    number: '04',
    title: 'Terms of Use & Permitted Monitoring Scope',
    shortTitle: 'Terms of Use',
    paragraphs: [
      'Subject to your ongoing compliance with these Legal Terms, the Operator grants you a limited, revocable, non-exclusive, non-transferable, invite-only license to access and use the Platform and its scanner audio feed solely for personal or internal non-commercial situational monitoring within the Downtown Memphis community.',
      'You expressly agree that the feed and Platform are provided with no guarantee of uptime, availability, accuracy, or continuity. The Operator may modify, pause, rate-limit, restrict, or permanently discontinue any feature, audio feed, map layer, or account at any time without notice or liability.',
    ],
    bullets: [
      'Personal, Non-Commercial Monitoring Only: You may not sell, lease, license, monetize, rebroadcast, restream, syndicate, or commercially exploit the scanner feed, transcripts, incident data, or any portion of the Platform.',
      'No Scraping or Automated Extraction: Automated scraping, bulk downloading, archiving, or redistribution of Platform data, member reports, audio streams, or Lookout board content is strictly prohibited.',
      'Confidentiality of Invite-Only Content: Non-public reports, officer notes, Lookout details, and member-submitted information are confidential to the invited community and must not be reposted to public social media, news outlets, or unauthorized third parties.',
      'Accurate, Good-Faith Reporting: Any report you submit must be truthful, based on direct observation, and focused on observable behavior, locations, clothing, or vehicles — never unlawful profiling, harassment, defamation, or false alarms.',
    ],
  },
  {
    id: 'conduct',
    number: '05',
    title: 'Prohibited Conduct, Lawful Scanner Use & No Vigilantism',
    shortTitle: 'Prohibited Conduct',
    paragraphs: [
      'You are solely responsible for ensuring that your access to and use of the Platform and any radio scanner audio complies with all applicable federal, state, and local laws, including the Communications Act of 1934 (47 U.S.C. § 605), the Electronic Communications Privacy Act, and Tennessee statutes governing radio monitoring and emergency communications.',
      'The Platform is strictly a passive awareness and reporting tool. You agree never to take the law into your own hands, confront suspects, engage in vigilantism, or use information from this Platform in any manner that endangers yourself or others.',
    ],
    bullets: [
      'No Interference with Law Enforcement: You may never use scanner audio, map locations, or incident alerts to obstruct, track, evade, ambush, or interfere with law enforcement officers, firefighters, or emergency medical personnel.',
      'No Unlawful Purpose: You may never use scanner transmissions or incident reports to commit, facilitate, or conceal any crime, or to solicit business at emergency scenes (e.g., unauthorized towing, remediation, or legal solicitation).',
      'No Misrepresentation: You may not impersonate any law enforcement officer, government official, business owner, or Platform administrator.',
      'No Security Circumvention: You may not attempt to bypass authentication, access controls, row-level security, rate limits, or invite gates, nor probe or disrupt the Platform’s servers or third-party relays.',
    ],
  },
  {
    id: 'privacy',
    number: '06',
    title: 'Privacy Policy & Data Practices',
    shortTitle: 'Privacy Policy',
    callout:
      'The site collects standard server logs and invited account/report records, but does NOT record or store live listener audio streams; listener IP addresses are NOT tracked for identification.',
    paragraphs: [
      'We design the Platform around privacy minimization. When you listen to the live police scanner audio stream, the Platform does NOT record or store listener audio streams, and listener IP addresses are NOT tracked, profiled, or stored for personal identification.',
      'Standard infrastructure and web-server logs (such as ephemeral HTTP request telemetry, error diagnostics, and security rate-limiting counters processed by our hosting providers) may be generated automatically for operational reliability, abuse prevention, and system security, and are not used to build listener identification profiles.',
      'For invited accounts, we collect only the information necessary to operate the invite-only network: your work email address, display name, role, optional passkey public keys, optional business storefront name/address, legal acceptance timestamp and policy version, and any incident reports, notes, or photos you voluntarily submit.',
    ],
    bullets: [
      'Live Listener Audio & IP Privacy: Live scanner audio streams played in your browser are not recorded or stored per listener, and listener IP addresses are not tracked for personal identification.',
      'Community Report Privacy: On community-shared incident feeds and the optional public map, reporter identities, personal contact details, raw transcripts, and private photos are stripped by database-level privacy controls and coordinates on the public map are snapped to approximate block-level locations.',
      'Incident & Audit Records: Voluntary incident reports, officer triage updates, and administrative invite/acceptance logs are stored in access-controlled databases protected by Row-Level Security (RLS).',
      'Third-Party Infrastructure: The Platform relies on trusted service providers for hosting, database storage, authentication emails, optional voice transcription/TTS when you initiate a voice report, and upstream radio streaming. Those providers process data solely as needed to deliver their respective services.',
      'No Sale of Personal Data: The Operator never sells, rents, or trades your personal information or listening activity to advertisers, data brokers, or third parties.',
      'Data Requests: Invited users may update their profile or storefront details in Settings or request account removal by contacting a Platform administrator.',
    ],
  },
  {
    id: 'indemnification',
    number: '07',
    title: 'Indemnification & Hold Harmless',
    shortTitle: 'Indemnification',
    callout:
      'You agree to defend, indemnify, and hold the Operator completely harmless from any and all claims, damages, losses, or legal liabilities arising from your use of the Platform or reliance on its audio or reports.',
    paragraphs: [
      'To the fullest extent permitted by applicable law, you agree to defend, indemnify, and hold harmless the site Operator, its owners, administrators, developers, maintainers, contributors, volunteers, partners, and affiliates (collectively, the "Operator Parties") from and against any and all claims, demands, lawsuits, regulatory actions, investigations, losses, damages, liabilities, judgments, settlements, fines, penalties, costs, and expenses (including reasonable attorneys’ fees and court costs) arising out of or relating to:',
    ],
    bullets: [
      'Your access to, use of, inability to use, or misuse of the Platform, dashboard, incident map, Lookout board, or any audio feed;',
      'Any reliance placed by you or any third party acting on your behalf on scanner audio, audio clips, AI transcripts, community incident reports, spoken alerts, or map data — including any decision made or omitted in an emergency or safety-related situation;',
      'Any incident report, photograph, description, Lookout sighting, voice recording, or other content submitted or shared by you through the Platform (including claims of defamation, invasion of privacy, civil rights violations, or false reporting);',
      'Your breach or violation of these Legal Terms, your unauthorized sharing of invite-only credentials, or your violation of any federal, state, or local law or the rights of any third party;',
      'Any bodily injury, property damage, business interruption, or economic loss connected in any way to your use of the Platform or actions taken in response to information observed on the Platform.',
    ],
  },
  {
    id: 'warranty-disclaimer',
    number: '08',
    title: 'Disclaimer of All Warranties ("AS IS" & "AS AVAILABLE")',
    shortTitle: 'No Warranties',
    paragraphs: [
      'THE PLATFORM, ALL SCANNER AUDIO FEEDS, TRANSCRIPTS, INCIDENT MAPS, REPORTS, ALERTS, AND RELATED SERVICES ARE PROVIDED STRICTLY ON AN "AS IS," "WHERE IS," AND "AS AVAILABLE" BASIS, WITH ALL FAULTS AND WITHOUT WARRANTY OF ANY KIND.',
      'TO THE MAXIMUM EXTENT PERMITTED BY LAW, THE OPERATOR PARTIES EXPRESSLY DISCLAIM ALL WARRANTIES, REPRESENTATIONS, AND CONDITIONS OF ANY KIND — WHETHER EXPRESS, IMPLIED, STATUTORY, OR OTHERWISE — INCLUDING WITHOUT LIMITATION ANY IMPLIED WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, TITLE, NON-INFRINGEMENT, ACCURACY, COMPLETENESS, TIMELINESS, QUIET ENJOYMENT, OR SYSTEM AVAILABILITY.',
      'NO ADVICE, ALERT, TRANSCRIPT, OR INFORMATION — WHETHER ORAL, AUDIO, OR WRITTEN — OBTAINED THROUGH THE PLATFORM CREATES ANY WARRANTY OR LEGAL DUTY NOT EXPRESSLY STATED IN THESE LEGAL TERMS.',
    ],
  },
  {
    id: 'liability',
    number: '09',
    title: 'Limitation of Liability, Assumption of Risk & Release',
    shortTitle: 'Limitation of Liability',
    paragraphs: [
      'ASSUMPTION OF RISK: You expressly acknowledge and assume all risks associated with using an unofficial, unvetted, community-sourced safety dashboard and live radio scanner feed, including the risk of delayed, incomplete, inaccurate, or unavailable information.',
      'EXCLUSION OF DAMAGES: TO THE MAXIMUM EXTENT PERMITTED BY APPLICABLE LAW, IN NO EVENT SHALL THE OPERATOR PARTIES BE LIABLE TO YOU OR ANY THIRD PARTY FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, EXEMPLARY, OR PUNITIVE DAMAGES WHATSOEVER — INCLUDING DAMAGES FOR PERSONAL INJURY, WRONGFUL DEATH, PROPERTY DAMAGE, THEFT, LOSS OF PROFITS, BUSINESS INTERRUPTION, LOSS OF DATA, OR EMOTIONAL DISTRESS — ARISING OUT OF OR IN ANY WAY CONNECTED WITH YOUR ACCESS TO, USE OF, INABILITY TO USE, OR RELIANCE ON THE PLATFORM OR ANY SCANNER AUDIO OR INCIDENT REPORT, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGES AND REGARDLESS OF THE LEGAL THEORY (CONTRACT, TORT, NEGLIGENCE, STRICT LIABILITY, OR OTHERWISE).',
      'LIABILITY CAP & RELEASE: Because this Platform is provided on an invite-only community basis without fee to individual listeners, the total aggregate liability of the Operator Parties for any and all claims arising out of or relating to the Platform shall not exceed ZERO DOLLARS ($0.00) or the absolute minimum amount permitted by applicable law. You hereby irrevocably release and discharge the Operator Parties from all claims, demands, and damages of every kind, known and unknown, arising out of disputes with other users, third parties, or reliance on unofficial feeds.',
    ],
  },
  {
    id: 'third-party',
    number: '10',
    title: 'Third-Party Feeds, Public Data & External Links',
    shortTitle: 'Third-Party Services',
    paragraphs: [
      'The Platform integrates or relays third-party sources, including radio scanner audio relays (such as Broadcastify feeds), public municipal open-data feeds (such as City of Memphis / MPD open incident records), mapping tile providers, and cloud/AI processing APIs.',
      'The Operator does not control, verify, endorse, or guarantee the legality, accuracy, uptime, or privacy practices of any third-party feed or external service, and disclaims all liability arising from outages, inaccuracies, omissions, or changes made by third-party providers.',
    ],
  },
  {
    id: 'governing-law',
    number: '11',
    title: 'Governing Law, Venue, Severability & Survival',
    shortTitle: 'Governing Law',
    paragraphs: [
      'Governing Law & Venue: These Legal Terms and any dispute arising out of or relating to the Platform shall be governed by and construed in accordance with the laws of the State of Tennessee, without regard to conflict-of-law principles. Any permitted legal action shall be brought exclusively in the state or federal courts sitting in Shelby County, Memphis, Tennessee, and you irrevocably consent to the personal jurisdiction and venue of those courts.',
      'Severability & Waiver: If any provision of these Legal Terms is held invalid, illegal, or unenforceable by a court of competent jurisdiction, that provision shall be enforced to the maximum extent permissible and the remaining provisions shall remain in full force and effect. Any failure by the Operator to enforce any right or provision shall not constitute a waiver of that right.',
      'Survival & Entire Agreement: Sections relating to Non-Affiliation, Emergency & Scanner Disclaimers, Prohibited Conduct, Privacy, Indemnification, Disclaimer of Warranties, Limitation of Liability, and Governing Law shall survive termination of your account or access. These Legal Terms constitute the entire agreement between you and the Operator regarding the Platform.',
    ],
  },
  {
    id: 'updates',
    number: '12',
    title: 'Modifications to These Terms & Acceptance Record',
    shortTitle: 'Updates & Acceptance',
    paragraphs: [
      'The Operator may revise, expand, or harden these Legal Terms at any time to reflect operational, technical, or legal developments. The effective version date appears at the top of this page.',
      'Upon first signing in to the Platform — and whenever material updates are published — authorized users are required to affirmatively review and accept these Legal Terms before accessing the dashboard. Furthermore, your continual use of any portion of the Platform at any time constitutes your ongoing agreement to the then-current Legal Terms.',
    ],
  },
];

/** Short reusable legal notices used across auth screens, footers, and scanner widgets. */
export const SHORT_NOTICES = {
  emergencyAndNonAffiliation:
    'Emergency? Call 911 immediately. This invite-only platform is NOT affiliated with any law enforcement or government agency and is NOT an official dispatch channel.',
  scannerDisclaimer:
    'Unofficial, unvetted scanner audio — transmissions may be delayed or omitted. Not for emergency use or personal safety. Personal, non-commercial monitoring only; no audio streams or listener IPs are tracked for identification.',
  continualUse:
    'Continual use of this invite-only platform means you agree to the Terms of Use, Privacy Policy, Disclaimers, and Indemnification.',
} as const;
