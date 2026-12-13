# Moving Rota-OC to MyGovCloud@PDSA

The plan for moving to government hosting has two stages:

1. **Stage 1, this document:** move the website, API, database and files to **MyGovCloud@PDSA**, the government cloud run by Jabatan Digital Negara (JDN). This settles the cloud-policy issues in PKPA 1/2021 ([gamma-publishing.md](gamma-publishing.md), section 8).
2. **Stage 2:** publish the mobile app through **GAMMA**, under the Government of Malaysia store account ([gamma-publishing.md](gamma-publishing.md)). The app's API address and package name change once, for that release.

**Source:** "JDN MyGovCloud@PDSA Submission Guide & Checklist", a 4-page submission guide the owner gathered (Dec 2026), checked against PKPA 1/2021 Lampiran B and the code. It isn't an official JDN document, so form names, the submission address and the approval body are **to confirm with the agency's ICT division (BPM) and JDN** (section 6).

## 1. Who does what

The application goes **from the agency, not from Beseri-Tech**:

1. Our unit sends a formal request or memo to the ministry's ICT division (BPM, for example KKM's Bahagian Pengurusan Maklumat) asking for MyGovCloud@PDSA hosting.
2. The ministry's ICT committee (**JPICT**) approves the system architecture and hosting plan, recorded in meeting minutes or a letter.
3. BPM submits the application to JDN at **dc@jdn.gov.my**, with the forms in section 2.
4. JDN sets up the VMs, network and VPN, and the system is moved in (section 5).

Beseri-Tech's part: the technical documents, the JPICT paper's technical sections, the forms' contents, and the move itself.

## 2. Checklist before submitting

**Approvals and administration**
- [ ] **Formal request** from the unit to BPM (*Surat Permohonan Rasmi / Memo Dalaman*).
- [ ] **JPICT approval** of the architecture and hosting plan (*Minit Mesyuarat* or letter).
- [ ] **Data classification signed by the agency's ICT Security Officer (ICTSO).** Patient and officer personal data: *Terhad* or *Sulit*. This also confirms the data is kept in Malaysia.
- [ ] **Named administrators:** the system owner and technical contacts. They are **government officers** responsible for the servers, database and security patches.

**Technical documents**
- [ ] **System proposal and architecture diagram:** zones (web and app, database, storage), ports, and external gateways (push).
- [ ] **Official subdomain** (`*.gov.my`) and TLS certificate, replacing Cloudflare Pages and Tunnel.
- [ ] **Data migration plan:**
  - export the database and R2 files;
  - move them encrypted;
  - import them into PDSA;
  - **securely delete them from the commercial servers**, which PKPA 1/2021's exit rules require too.
- [ ] **Security test plan:** confirm that VAPT is done on the PDSA environment before go-live.

**JDN forms**
- [ ] **Borang PDSA-2**, virtual servers: number of VMs, OS, vCPU, RAM and disks (section 3).
- [ ] **Borang PDSA-4**, firewall and network: public IP, inbound and outbound rules, and administrator VPN (section 4).

PKPA 1/2021's own appendix names its forms **B1** (new application), **B2** (more services) and **B3** (more resources), addressed to the JDN Director-General. Ask BPM which set applies now.

## 3. Servers (Borang PDSA-2)

**Recommended: two VMs**, keeping the database apart from the internet, which is the usual hardening.

| | VM 1: web, API, files | VM 2: database |
| --- | --- | --- |
| Runs | Nginx or Caddy (website and TLS), the API container, MinIO (file storage) | PostgreSQL |
| OS | Ubuntu 24.04 LTS or RHEL, 64-bit | Ubuntu 24.04 LTS or RHEL, 64-bit |
| vCPU | 4 | 4 |
| RAM | 8 GB | 8–16 GB |
| OS and app disk | 60 GB (OS, Docker images) | 60 GB (OS, database engine) |
| Data disk | 150–200 GB (MinIO files) | 100 GB (database and local dumps) |
| Network zone | DMZ / app zone, public IP through the firewall | Internal zone, no internet access |

**Single-VM alternative,** if BPM prefers one server to start: 6–8 vCPU, 16 GB RAM and 250 GB or more of storage.

**For comparison:** today's server has 2 vCPU, 4 GB RAM and 60 GB.

**Choosing the package:** PDSA's IaaS packages are Standard (development and staging), Enterprise (production with backup) and Premium (with disaster recovery). Production should be at least **Enterprise**, so PDSA keeps backups away from VM 1 (section 5).

**Staging:** a separate staging environment on PDSA is a decision to make. If it stays outside PDSA, it must not hold real patient data.

## 4. Firewall (Borang PDSA-4)

The guide's matrix, with the rows the current code also needs, marked **added**:

| Direction | From | To | Port | Purpose |
| --- | --- | --- | --- | --- |
| In | Internet, ministry network | VM 1 public IP | 443 TCP | Website and mobile API |
| In | Internet, ministry network | VM 1 public IP | 80 TCP | Redirect to HTTPS |
| In | PDSA admin VPN | VM 1, VM 2 | 22 TCP | Maintenance and deployment, never from the internet |
| Internal | VM 1 | VM 2 | 5432 TCP | API to PostgreSQL |
| Out | VM 1 | `fcm.googleapis.com` and Google's OAuth host (`oauth2.googleapis.com`) | 443 TCP | Android push, **if the API sends to FCM directly** (section 5) |
| Out | VM 1 | `exp.host` | 443 TCP | **Added:** push through Expo's service, which the code uses **today** |
| Out | VM 1 | `api.push.apple.com` | 443 TCP | **Added, later:** iPhone push, if sent directly to Apple |
| Out | VM 1 | The SMTP server (or the ministry's mail relay) | 587 TCP | **Added:** email (invites, password reset, notices) |
| Out | VM 1, VM 2 | OS repositories, `ghcr.io` | 443 TCP | Security patches and Docker image pulls |

## 5. What changes in Rota-OC

| Part | Today | On PDSA | Code or config work |
| --- | --- | --- | --- |
| Website | Cloudflare Pages | Served by Nginx or Caddy on VM 1, under the `.gov.my` domain | Build the web app at deploy time, plus a web server config |
| API | Docker on a VPS, through Cloudflare Tunnel | Docker on VM 1, with no tunnel | Compose file for PDSA; trusted-proxy setting for Nginx/Caddy |
| Database | PostgreSQL on the VPS | PostgreSQL on VM 2 | Connection string only |
| Files (leave documents) | Cloudflare R2 | MinIO on VM 1, encrypted at rest | **Small code change:** the storage endpoint is fixed to `*.r2.cloudflarestorage.com` (`R2Options.Endpoint`). Add a setting for MinIO's address. |
| Database backups | R2 (`rota-db-backup` bucket) | PDSA's backup service (Enterprise package), or MinIO on VM 1 plus PDSA backup | The same endpoint setting. A backup on VM 1 alone isn't off-site. |
| Push | API to Expo's push service, then FCM (Android) or APNs (iPhone) | Unchanged if `exp.host` is allowed; otherwise the API sends to FCM directly | **Decision:** keep Expo push (one more outbound host) or send to FCM and APNs from the API (new code, Google and Apple credentials on the server) |
| Email | SMTP | SMTP, or the ministry's mail relay | Config only |
| Domain | `zogami.uk` | `*.gov.my` from BPM or JDN | App Links file and the mobile app's API and web addresses change: a new app build, done together with the GAMMA package rename |
| Deployment | Watchtower pulls from `ghcr.io` | Same, if `ghcr.io` is allowed; or deploys over the admin VPN | None, or a deploy script |

**Push contents: conflict with the guide.** The guide says push messages carry **no personal data**, only a general signal, with details loaded from the API after sign-in. Since PR #100, Rota-OC's pushes carry the notice's **full title and body**, for example "Dr … asks to swap on-call dates" and swap notes, at the owner's request. Patient data is never in a push. If the ICTSO classifies officer names as *Terhad* or *Sulit*, the pushes go back to generic text ("You have a new rota notice"). The code already did that before PR #100, so it's a small revert.

## 6. To confirm with BPM and JDN

1. **Approval body:** the guide names **JPICT** (the ministry's committee). PKPA 1/2021 names **JTISA** for cloud subscriptions. MyGovCloud@PDSA isn't a commercial subscription, so JPICT is likely enough, but confirm.
2. **Forms:** PDSA-2 and PDSA-4 (the guide) versus B1–B3 (PKPA 1/2021's appendix).
3. **Who pays** for the VMs, and the minimum package for production (Enterprise or Premium).
4. **Outbound access:** Expo's push host, Google FCM, Apple push, SMTP and `ghcr.io`.
5. **Admin access for Beseri-Tech:** can the developer get VPN access, or must a government officer run deployments?
6. **Push contents:** may officer names appear in notifications?
7. **Staging:** on PDSA too, or kept outside with test data only?
8. **Domain:** the subdomain (for example `rota-oc.<agency>.gov.my`) and who issues the TLS certificate.
