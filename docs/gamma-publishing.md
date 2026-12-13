# Publishing through GAMMA (Government of Malaysia account)

Notes from **Garis Panduan Pembangunan Aplikasi Mudah Alih Sektor Awam (GP-PAMASA), Versi Beta**, Jabatan Digital Negara (JDN), Kementerian Digital. Read on 13 Dec 2026. The guideline is a beta, so check the current version and **SAKP MAMPU Bil. 1/2021 (Garis Panduan Perkhidmatan GAMMA)** before applying.

The guideline marks rules with three strengths, kept here:

- **MUST** (*MESTI*, *perlu*, *hendaklah*): required for publishing.
- **Should**: expected, and JDN may ask about it.
- **Encouraged** (*digalakkan*, *boleh dipertimbangkan*): good practice, not checked.

## 1. What GAMMA is

- GAMMA (Galeri Aplikasi Mudah Alih Kerajaan Malaysia) is run by JDN (formerly MAMPU). **All government apps MUST be published through GAMMA** (SAKP 1/2021), under one store account, **"Government of Malaysia"**, held by JDN.
- **Who publishes:** the public-sector agency applies through the GAMMA admin portal, <https://gamma.malaysia.gov.my/administrator>. JDN reviews the app, then publishes it to Google Play, the Apple App Store and Huawei AppGallery.
- **Who owns it:** the account belongs to JDN, but the app stays the agency's property, and the agency is fully responsible for it (7.7).
- **GAMMA services:**
  - upload a new app;
  - update a version;
  - remove an app;
  - move an existing store app from an agency or contractor account to the government account.
- **Who can use GAMMA:** federal and state agencies, federal and state statutory bodies, and local authorities. Beseri-Tech can't apply itself: the **owning agency** (the department the dental officers belong to) applies, and Beseri-Tech is its developer.

## 2. How Rota-OC classifies

| Item | Rota-OC | Source |
| --- | --- | --- |
| Service type | **G2E** (Government-to-Employee): officer self-service, like leave applications | Table 1 |
| App category (MUST pick one of 26) | **Produktiviti** (21: task and time management) is the closest. **Perubatan** (19) is the alternative because of the case log. | Table 2 |
| SDG (MUST pick at least one) | **3, Good Health and Well-being** | Table 3 |
| User category | **Pengguna dalaman** (agency staff only) | Table 10 |
| Publication category | **Enterprise App** (internal users, restricted access) | Table 11 |
| Publication scope | **Pengguna Terhad** (restricted users) | Table 21 |
| App name | 30 characters at most: "Rota-OC" fits | Table 8 |

The category and SDG go on the GAMMA upload form.

**What "restricted users" means for us** (Table 21, 7.8):
- **Android:** Google Play and Huawei AppGallery.
- **iPhone:** through **JDN's Apple Enterprise Developer Account**. That's the route for iPhones, so no Beseri-Tech Apple Developer account is needed to reach officers.
- **Download:** a restricted app can be offered from the **GAMMA portal only**, without a public store listing, or through the **GAMMA.my** app.
- **Rules:** the app must not be reachable by outsiders, and its data is restricted.

**Evaluation matrix** (Appendix 1, optional): the agency can score the app to justify building it. The score also picks the channel: a target-user score below 3 means GAMMA portal only, and 3 or more means the stores. The template is on the GAMMA portal.

## 3. Conditions for publishing (7.3.1)

1. **App and data MUST be owned and fully controlled by the agency.**
2. Free: no charge or subscription to users.
3. No provocative or seditious content, nothing breaching ICT security policy, nothing political, religious, racial, royal, pornographic or gambling-related (1.4.5).
4. Has a core function, not just information or an e-book. Rota-OC qualifies.
5. Security testing and hardening done and verified by the agency.
6. A help or customer-service channel for users.
7. **SDK and libraries updated at least once a year**, and the app maintained at least every 12 months (8.3.3).
8. An app inactive for 12 months is to be deactivated through GAMMA (8.3.2d).

## 4. Technical requirements (Table 22)

| Item | Requirement | Rota-OC today |
| --- | --- | --- |
| **App / bundle ID** | **`my.gov.onegovappstore.<yourappname>`** | `uk.zogami.rotaoc`: **must change** (section 7) |
| Signing keystore | The agency MUST keep the Java keystore (`.jks` / `.keystore`) | Held by EAS. The owner exports it with `eas credentials` and hands it to the agency. |
| Icon | 512 × 512 px, 32-bit PNG or JPEG. iOS: not transparent. | To produce |
| App file | `.aab` / `.apk` (Android, Huawei), `.ipa` (iOS), **30 MB at most** | Not measured. Build an `.aab` and check. |
| Phone screenshots | Android: JPEG or 24-bit PNG, 320–3840 px. iOS: 1242 × 2688, or 1320 × 2868 / 1290 × 2796 (6.7"/6.9"). | To produce |
| Tablet screenshots | Android: 320–3840 px. iOS: 2048 × 2732 (12.9" iPad Pro). | Only if tablets are supported |
| Banner | 1024 × 500 px, 32-bit | To produce |
| Store policy forms | Android: <https://forms.gle/P8meCkfpvtE5L6gL8>. iOS: <https://forms.gle/5YLJqjdAiybcQvBe8>. | The agency fills them in |

## 5. What the app itself must have

**Mandatory content (4.6, MUST)**
- **Agency information:** the agency's name as the app's owner.
- **Privacy policy:** a dedicated **web page with its own URL**, following Appendix 5's sections:
  - privacy;
  - personal information (disclaimer);
  - data collected and shown;
  - effect of refusing data;
  - confidentiality (laws such as **PDPA 2010, Akta 709**);
  - data security;
  - changes, contact and last-updated date.
  Appendix 6 is GAMMA.my's own policy as an example.
- **Contact us:** the agency's contact details.

**UI elements (Table 13, MUST)**
- **Logo:** a unique logo on at least one screen, used consistently.
- **App icon:** unique, reflects the function, and meets Table 22.
- **Menus:** easy to reach, **112–280 dp** wide (the Material 3 menu width).
- **Buttons:** easy to reach and understand, so the app doesn't rely on the phone's physical buttons. **Uniform, at least 40 dp tall.**
- **Forms:** short, split into sections (tabs, accordions, sliders).
- **Version:** the current app version shown.

**Expected design qualities (4.5.6)**
- Responsive layouts.
- WCAG accessibility (contrast, readable text, screen readers).
- Touch-sized targets.
- **Permissions asked one by one, with an explanation, and each refusable.**
- **No tracking libraries without the user's consent.**
- Haptic feedback, native components, and simple gestures with visual hints.

**Security design (4.8)**
- **Login MUST use multi-factor authentication** (4.8.2): **biometrics or a one-time password**.
- Sensitive data encrypted at rest and in processing.
- HTTPS/TLS only.
- Screens with classified data labelled (*terhad, sulit, rahsia, rahsia besar*).
- Confidential values masked (`*`).
- **A confirmation step before critical actions:** deleting data, changing the password, sending classified data.

## 6. Development, testing and after release

**Development (chapter 5)**
- **Permissions:** ask only for what's needed, with a clear reason.
- **Battery:** limit wake locks and background work.
- **Secure coding, encouraged:**
  - **certificate pinning**;
  - code review;
  - **code obfuscation**;
  - encryption only with algorithms on the **AKSA MySEAL** list (<https://mykripto.cybersecurity.my>).
- **On-device storage (Table 14):** "**Sensitive and classified information must not be stored in a local database.**" Files on the device need periodic clean-up.
- **APIs:**
  - HTTPS with token auth;
  - clear error handling by status code;
  - caching and offline handling;
  - retries when rate-limited;
  - **versioning such as `/api/v1/*`, with backward compatibility**;
  - **API documentation** (endpoints, request formats, responses, data dictionary; template in Appendix 8).
- **Third-party libraries (Table 16):** check compatibility, popularity and support, documentation, **licence**, size, maintenance, known vulnerabilities and long-term sustainability.
- **Cloud services and MBaaS** (5.2.7): push, auth and storage services must follow **PKPA Bil. 1/2021 (Dasar Perkhidmatan Pengkomputeran Awan Sektor Awam)**, summarised in section 8, and the cloud security guideline **SPA Bil. 2/2021**. This covers Expo (EAS builds), Firebase (FCM) and Cloudflare (Pages, R2).
- **Errors and logging (5.3.3):**
  - friendly error messages that never expose sensitive data;
  - minimal logging in release builds;
  - a global exception handler;
  - crash reporting and remote error logs (Crashlytics is the example).
- **Compatibility (5.3.1):** notches and cut-outs, large touch targets, older OS versions (current minimums are on the GAMMA portal), and help or support inside the app. Languages only if needed.

**Testing (chapter 6, done by the agency before publishing)**
- **Functional tests** by both developers and users. They cover the code, integrations with other systems and the whole app.
- **User acceptance in two rounds:**
  1. **alpha**, with internal agency users;
  2. **beta**, with selected external users.

  Bugs are fixed and re-tested by users.
- **Usability test:** 5–10 users with set scenarios (Table 18).
- **Non-functional tests, at least:**
  - **security assessment, before every release.** It must include **VAPT, SAST and DAST** (Table 19), scoped to **Surat Pekeliling Am Bil. 4/2024** (NACSA's ICT security assessment guideline);
  - **performance:** load and stress tests on the API (response time, CPU, memory, traffic) and on-device profiling.
- **Device tests:**
  - on **real devices** for **Android, iOS and Huawei**;
  - set a **minimum OS version**;
  - cover screen sizes;
  - set minimum memory and storage.
- **Checklist (Appendix 7):** the agency fills it in, signs it, and emails it to **supports-gamma@jdn.gov.my**. JDN then checks each device and the store policies before sending the app to the stores.

**After release (chapter 8)**
- **Impact study** once, **six months after launch** (ROI), against the KPIs set at the start.
- **Monitoring:**
  - app and API performance (load time, error rates);
  - user feedback through GAMMA portal reviews and store ratings (an in-app rating prompt is encouraged; JDN can give the agency reviewer access);
  - usage statistics (active users, retention, session length), shown in the GAMMA admin portal;
  - regular reporting in agency management meetings.
- **Maintenance:** at least every 12 months, covering minor UI changes, library and framework patches, privacy-policy updates, and change requests.

**Agency process around the project** (chapter 2; the agency's job, not code): approval from top management, a project plan (PPrISA), a formally appointed governance committee and project team with terms of reference, a PMO, and change management (promotion, roadshows). The guideline points to **KRISA** for documents in each phase and to JDN's **DevOps framework**.

## 7. What this means for Rota-OC

**Decisions to revisit**
1. **Package name.** GAMMA requires `my.gov.onegovappstore.<name>`, for example `my.gov.onegovappstore.rotaoc`. This replaces the earlier decision to keep `uk.zogami.rotaoc`. Changing it means:
   - a new Firebase Android app and `google-services.json`;
   - a new FCM key uploaded to Expo;
   - new EAS Android credentials, so a new SHA-256 in `assetlinks.json`;
   - the iOS bundle ID changes too;
   - a reinstall for pilot users, since Android treats it as a different app.

   Make the change once, before the first GAMMA build. The pilot can stay on the old name.
2. **Ownership.** "App and data owned and fully controlled by the agency" means these must end up under the agency's control, or with a written agreement that satisfies it:
   - the servers and database;
   - R2 buckets, Cloudflare, Expo/EAS, Firebase and GitHub;
   - the signing keystore.

   This is the largest non-code item.
3. **Cloud services.** PKPA 1/2021 (section 8) requires cloud use to be approved by JTISA and bought through the government's Cloud Framework Agreement, or hosted on MyGovCloud@PDSA. Today's hosting (our own server, Cloudflare, Expo, Firebase) is outside both routes, so the agency has to either:
   - apply to JTISA for the services it keeps; or
   - move the API and database to MyGovCloud@PDSA virtual machines. The Docker stack fits its IaaS packages.

   **Chosen path:** move to MyGovCloud@PDSA first, then publish through GAMMA. See [mygovcloud-pdsa.md](mygovcloud-pdsa.md).

   Expo's push relay is no longer used: the worker sends push directly to FCM and APNs. Firebase (FCM) and Apple (APNs) stay, because Android and iPhone require them; the circular doesn't cover them, so ask whether they're acceptable.

**Gaps in the app**

| Requirement | Status | Work |
| --- | --- | --- |
| MFA at login (MUST) | Password only. The app lock with Face ID or fingerprint is a gate on the phone, not a second sign-in factor. | Ask JDN whether the biometric app lock is enough. If not, add an email one-time code at sign-in (the API already sends mail). |
| Agency name, privacy policy URL, Contact us (MUST) | More has Help only | A public privacy-policy page on the website (Appendix 5 sections), and agency, Privacy policy and Contact us rows in More |
| App version shown | Done (More, "Rota-OC x.y.z") | None |
| Logo on a screen | Done (Home, More) | None |
| Buttons at least 40 dp, uniform | Mostly; not audited | One audit pass |
| Confirmation before delete and password change | Removing a case and swap actions confirm first | Check leave-request withdrawal and change password |
| No sensitive data in the local database | Case log and ETAP are never stored. The encrypted cache holds the rota, with officers' names and phone numbers. | Ask JDN whether an encrypted rota cache with staff phone numbers is acceptable, or leave phone numbers out of the cache |
| Encryption on the AKSA MySEAL list | SQLCipher uses AES-256 | Confirm AES-256 is on the current MySEAL list |
| Certificate pinning, obfuscation (encouraged) | Not done | Decide after the security test |
| API versioning and documentation | No `/api/v1` prefix; a minimum-version check exists | Write API documentation (Appendix 8). The `/v1` prefix is only an example in the guideline. |
| Crash reporting (encouraged) | None | An Expo-compatible crash reporter, if the cloud check allows one |
| App file 30 MB or less | Not measured | Build an Android `.aab` and check its size |
| Huawei devices | Not tested | Huawei phones have no Google services, so FCM push won't arrive there. Test on one, and decide whether Huawei push (HMS) is needed. |
| Security tests (VAPT, SAST, DAST) before each release | None | Agency-arranged, or a NACSA-listed tester |
| UAT alpha, then beta | The pilot is the alpha | Plan a beta with selected officers from another facility |

**The release path this gives**
1. The pilot as now; it counts as the alpha.
2. Rename the package. Add MFA if JDN requires it, plus the privacy policy, agency info and Contact us.
3. Beta, usability test, security tests, performance test, device tests (including Huawei and iPhone).
4. The agency submits through the GAMMA admin portal, with the Appendix 7 checklist, store forms, icon, screenshots and banner.
5. After launch: monitoring, the impact study at six months, and yearly library and SDK updates.

## 8. Cloud policy: PKPA Bil. 1/2021

**Pekeliling Kemajuan Pentadbiran Awam Bil. 1/2021, Dasar Perkhidmatan Pengkomputeran Awan Sektor Awam.** Issued by the Chief Secretary on 10 June 2021 (ref. MAMPU.600-1/17/1), in force from that date and still listed as in force. Source: <https://dasar.jdn.gov.my> (a scanned PDF of 62 pages). It has the circular itself (5 pages) and two appendices:
- **Lampiran A:** the public-sector cloud services guideline, with approval governance in A1 and A2.
- **Lampiran B:** the MyGovCloud@PDSA guideline, with application forms B1 to B3.

**The circular (para 7–16)**
- **Cloud for everything:** agencies **must use cloud technology for all ICT projects** (7a). They plan their procurement and budget around it (8), and consider cloud when upgrading an existing system (9).
- **Government cloud first:** agencies must **give priority to MyGovCloud@PDSA, especially for critical government applications** (7b). MyGovCloud@PDSA is MAMPU's (now JDN's) cloud in the Public Sector Data Centre.
- **Approval:** every cloud subscription needs approval and goes through the **Cloud Framework Agreement (CFA)**, the government's central panel contract with providers (11). Existing subscriptions with any provider must also comply (10).
- **Exceptions:** allowed where law, security, system architecture or high-performance processing prevents cloud use (12). The appendices don't say how to request one.
- **Who it applies to:** federal agencies, and by adoption state services, statutory bodies and local authorities (15).

**Approval and procurement (Lampiran A para 2.2.1, A1, A2)**
- **Approval:** the agency applies to **JTISA** (Jawatankuasa Teknikal ICT Sektor Awam) for **any** cloud subscription, **whatever its value**. MAMPU checks the application and is JTISA's secretariat.
- **Preparing the application:** the agency prepares:
  - a market study;
  - data classification;
  - a risk assessment (aligned with RAKKSSA);
  - a migration plan;
  - a backup plan.

  The cloud plan also goes in the agency's ICT plan.
- **Buying:** an approved agency buys from a CFA provider **through its appointed local reseller (MSP)**, under the ICT procurement circular, with its own contract that uses the CFA as its base.
- **What the contract's SLA covers:** quality, availability (for example 99.5–99.99%), security, **data ownership**, payment and termination.
- **Afterwards:** the agency appoints a cloud administrator (PPA) who reports usage regularly.

**Data**
- **Classification:** the agency must classify its data and pick the cloud model to match. The rules are in CGSO's cloud information-security guideline, which isn't part of this circular and is probably SPA 2/2021 (not read, section 9).
- **The agency:** keeps full control of and responsibility for its data.
- **MyGovCloud@PDSA isn't for:** RAHSIA and RAHSIA BESAR data, or systems whose law forbids data leaving the agency's premises. It doesn't say where those go instead.
- **Location:** no rule that data must stay in Malaysia. Providers can be domestic or foreign; the MSP must be a local company.
- **Leaving a provider:** an exit plan is required:
  - move or back up the data;
  - give notice;
  - delete the agency's data **at every provider location**, primary, backup and copies;
  - **the provider gives proof** that the data was sanitised.

**Provider requirements (Lampiran A para 2.2.2(d))**
- **Security:** an **ISO/IEC 27001** certificate from a body accredited or recognised by Jabatan Standard Malaysia, with its scope covering **ISO/IEC 27017** (cloud security) and **ISO/IEC 27018** (personal data in public clouds).
- **Business continuity:** **ISO 22301** certification, or a justification of an equal or better mechanism that MAMPU accepts.
- **Agency duties:** backups tested by restoring them, monitoring of availability, performance and security, and incident handling under the agency's own ICT security policy.

**MyGovCloud@PDSA (Lampiran B)**
- **What it is:** a government private cloud, run by MAMPU/JDN in a restricted government data centre. It covers 99.5% availability, 24×7 monitoring and ISO 27001.
- **Who can use it:** ministries, federal departments, state secretariats and their agencies, statutory bodies and local authorities, with the Director-General's approval.
- **Services:**
  - **IaaS virtual machines** in three packages: Standard (development and staging), Enterprise (production with backup), and Premium (with disaster recovery);
  - PaaS;
  - a few SaaS systems;
  - SSL VPN and co-location.
- **Applying:** a formal application through the head of department, using form B1. It gives users, data size, CPU, RAM, storage and bandwidth, network ports, a diagram, the OS and the expected savings. Then a meeting with MAMPU, an Operational Level Understanding, and an account on <https://mygovcloud.mampu.gov.my>.
- **The agency's own duties:** penetration and performance tests, licences, patching, a DR plan with a yearly DR drill, and moving its own servers in.
- **Not stated:** cost and who pays.

**What it means for Rota-OC**
- **Hosting:** run the API, database and backups on **MyGovCloud@PDSA** (the plain choice, and the circular's priority), or get **JTISA approval** and buy through the CFA.
- **Today's services:** the self-run server, Cloudflare Pages and R2, Expo (EAS builds) and Firebase have no JTISA approval and aren't bought through the CFA. Each one kept needs approval, or a replacement:
  - **website:** served from the same government VM as the API;
  - **backups:** go to PDSA storage;
  - **push:** sent directly to FCM and APNs by the worker (done). Huawei phones need Huawei Push Kit, which isn't built yet.
- **EAS builds:** a developer tool, and the circular doesn't mention it. Ask JDN whether they count as a cloud subscription.
- **Data classification:** the case log holds **patient data**. The agency has to classify it, with CGSO's guideline, before choosing where it lives.

## 9. Related government documents

- **SAKP MAMPU Bil. 1/2021:** GAMMA service guideline, with the upload and update procedure.
- **KRISA:** documents for each development phase. <https://sqa.jdn.gov.my>
- **PPrISA:** ICT project management.
- **DevOps framework:** <https://www.osdec.gov.my/index.php/pengenalan-projek/rangka-kerja/>
- **PKPA Bil. 2/2021:** public-sector data sharing policy.
- **PKPA Bil. 1/2021:** cloud policy, summarised in section 8.
- **SPA Bil. 2/2021**, *Garis Panduan Pengurusan Keselamatan Maklumat Melalui Pengkomputeran Awan*: cloud information security, probably the CGSO guideline PKPA 1/2021 refers to for data classification. **Not read:** the link in GP-PAMASA returns 404, and it isn't on the NACSA or JDN lists (checked 13 Dec 2026). Get a copy from the agency or NACSA.
- **Surat Pekeliling Am Bil. 4/2024:** ICT security assessment (NACSA).
- **Surat Pekeliling Am Bil. 3/2024:** information security risk management.
- **Panduan Perlindungan Data Peribadi Sektor Awam** and **PDPA 2010 (Akta 709).**
- **AKSA MySEAL:** approved cryptographic algorithms.
- **Panduan Reka Bentuk Perkhidmatan Digital Kerajaan:** <https://standard.digital.gov.my>
