# Round 1: Skeptic: is every Has and Configurable row really met?

**Slice:** all 82 Has and Configurable rows: HRIS 20 + 8, FMIS 24 + 6, LMS/UIS 17 + 7.
**Method:** I checked each row against the code, CBSUA's wording, the guides, the workbook (`HOW_TO`, `DECLINED`, `FORM_TEMPLATES`, `BUILD_QUESTIONS`) and `shared/form-catalog.js`. I only read; I ran nothing.

## Verdict

About 60 of the 82 rows hold as written. Most FMIS rows are solid; I checked PL-01, 68, 75, 82, 99 and 100 in the code. The problems sit in four places:

1. **Two rows contradict the workbook.** The workbook's `plan()` checks `DECLINED` before it looks at the status (`scripts/cbsua-requests-workbook.py:41`, `:81–88`). So UIS-PL-52 (Has) and LMS-PL-07 (Has) are shown to CBSUA as "Declined / redesigned". The UIS-PL-52 note even says the opposite of what was built: "not the student's view of own grades".
2. **Four of the 9 form-only Configurable rows are not fair.** Uploading a blank form does not answer a request about ATLAS's own prints or reports. Details are below.
3. **Has rows hide the open hiring defects.** PL-018, 021, 022 and 025 claim the flow works, but no row text mentions the open issues.
4. **Configurable rows have no steps.** 10 of the 12 non-form Configurable rows have no `HOW_TO` entry: HRIS 038 and 062; FMIS 02, 11 and 75; LMS 08 and 09; UIS 17, 20 and 48. In the workbook, `plan()` gives every Configurable row the text "Already an admin setting; set it during onboarding" and nothing more.

## The 9 form-only Configurable rows

The forms are all listed in `shared/form-catalog.js:46–106` and "Awaiting file". The "Get the form" links are wired up:

- T-10 and T-12: `public/js/hris/views/self.js:336`;
- T-22: `finance/views/disbursement.js:187`;
- T-33: `finance/views/property.js:100`.

Until each office sends its file, every screen shows "Form not uploaded yet". Configurable is fair where the request was only "give us the form":

| Row | Fair? | Why |
|---|---|---|
| HRIS PL-031 (PDS, T-01) | Yes | Blank CSC Form 212; ATLAS's own PDS is PL-017. |
| HRIS PL-035 (SALN, T-09) | Yes | `DECISION` overrides it in the workbook ("Decision needed"). That is consistent with the DPO hold. |
| FMIS PL-35 (Request/Notice, T-22) | Yes | Note that the void is one step by the accountant: no cashier request, so no separation of duties. |
| FMIS PL-112 (Return slip, T-33) | Yes | The return is recorded; the slip comes from the uploaded form. |
| HRIS PL-044 (WFH form, T-12) | With a caveat | A remote request takes no attachment (`buildRequest` accepts only medical certificates). The filled form cannot be attached. |
| HRIS PL-001 (legal/landscape) | **No** | The "budget forms" are ATLAS prints (T-30 is a `ref`, not a fill). `finance.css` has no `@page` at all, so the row's "Finance prints on A4" is wrong: the browser's default applies. Uploading the IPCR covers half the request. |
| HRIS PL-026 (dynamic headers) | **No** | The row itself says ATLAS's prints have no letterhead block. Uploaded forms carry their own header; payslips, the PSIPOP, the appointment papers, the COR and the TOR do not. |
| HRIS PL-036 (leave form header) | **No** | Leave is filed on screen and ATLAS prints no Form 6. The employee guide (`employee.md:93`) offers the paper form beside the on-screen request without saying whether both are needed: that invites double filing. |
| FMIS PL-34 (cancelled checks format) | **No** | The request is a *report* format. T-22 is the Request/Notice (PL-35), and there is no cancelled-checks report: the row says so, and the ACIC (PL-49) is still to build. |

## Other findings

**Critical: none. High:**
- **The UIS-PL-52 contradiction (above).** Also, the hold hides only the *final* grade. `/api/my/grades` still returns `standing()` (`server/classroom.js:482–487`), so a student on hold still sees the running percentage and points in Learn. With the setting off by default and the DPO's answer pending, this is Configurable, not Has.
- **PL-025 (appointment papers).** The papers are generated, but the Confirm step the row also claims has three problems:
  - it makes every hire a **Staff** account, faculty included (`server/appointment.js:525`; HR cannot give the teacher type);
  - pay starts on the **effective** date, not the date of assumption (`:530`);
  - the new record has no TIN or GSIS number.

  The wording is a placeholder ("Replace with the wording of the CSC form", `shared/appointment.js:15`). The layout is fixed and has not been checked against CS Form 33-A.
- **PL-018, 021 and 022 (merit selection).** An application can be moved to **Selected** from any stage, with no ratings and no accepted documents (`server/recruitment.js:606`). The ratings exist but nothing enforces them, and CSC's merit selection rules expect a comparative assessment.

**Medium:**
- **PL-038.** HR can add SPL and Wellness, and can fix the code clash by renaming Solo Parent Leave. Forced Leave (charged to VL, forfeited if unused) cannot be expressed: a type has no "charged to" rule (`shared/leave.js:8–16`). This is the open issue "leave types are not CSC-aligned".
- **PL-029** went Partly → Has on 2026-11-29 without any user walkthrough, and its effort is still S. "User-friendly" cannot be Has before a user has tried it.
- **PL-037 and PL-067.** The block works, but it checks a calendar-year lump sum with no accrual (`server/hris-leave.js:78–96`, see PL-039). Pending days are counted by the start date's year. Add a cross-reference to PL-039.
- **PL-033.** Faculty have a second, hand-typed employee number on the Learn account (`server/admin.js:63`). It is never generated and never linked to People's number.
- **UIS-PL-17 and 20.** There is one registrar name and title for every campus (`server/academic.js:283`). CBSUA's campuses have their own registrars, and there is no question to CBSUA about this.
- **UIS-PL-11.** The "To meet it" text is stale: self-approval is already refused, administrators included (`server/fees.js:296–297`).

**Low:**
- **FMIS PL-69** cites `finance-demo.js` as its evidence. The `'opening'` source kind is accepted (`server/finance.js:673`) but nothing ever creates it.
- **PL-065.** The bell only polls a count (`public/js/account/notifications.js:190`): new notices never pop up. "Pop up" is met only if it means the save toast.
- **The UIS summary table (`academic-lms.md:138`) is off.** It says Has 12 and Missing 8; the rows say 13 and 7. The tab totals sum to 60 Has against the brief's 61.
- **PL-004 is "Has, redesigned"** but is not in `DECLINED`, while LMS-PL-07 and LMS-PL-09 are. Treat redesigns one way.
- **UIS FHE billing CSV.** "Include assessed students" can bill students who are not officially enrolled (`public/js/academic/views/reports.js:53`). Guardian should look at this.

## Corrections

| Row | Current | Proposed | Why |
|---|---|---|---|
| UIS-PL-52 | Has | **Configurable**; remove from `DECLINED`; Where: "final grades only; Learn's running % stays visible" | The setting is off by default and the DPO is pending; the workbook says "Declined"; `classroom.js:487`. |
| LMS-PL-07 | Has, in `DECLINED` | Remove from `DECLINED` (plan: No build needed) | The matrix and the workbook disagree. |
| HRIS PL-001 | Configurable | **Partly**; Where: "Finance sets no paper size (browser default)" | The budget forms are ATLAS prints; `finance.css` has no `@page`. |
| HRIS PL-026 | Configurable | **Partly** | ATLAS's own prints have no letterhead. |
| HRIS PL-036 | Configurable | **Partly**; guide: say whether the paper Form 6 is still needed | No Form 6 from the on-screen request; risk of double filing. |
| FMIS PL-34 | Configurable | **Partly**; tag: none (T-22 belongs to PL-35) | A report format was asked for; no report exists. |
| HRIS PL-038 | Configurable | **Partly** | Forced Leave cannot be configured. |
| HRIS PL-029 | Has | **Partly** | Not yet walked through with users; effort S is still listed. |
| HRIS PL-025 | Has | Has (papers); Where: add the Staff account type, the effective-date pay start and the missing TIN/GSIS | The Confirm defects are not on the matrix. |
| HRIS PL-018, 021, 022 | Has | Has; Where: "Selected is allowed without ratings or documents" | `recruitment.js:606`. |
| HRIS PL-037, 067 | Has | Has; "balances as PL-039" | No accrual. |
| UIS-PL-11 | "Remove the admin exception (fees.js:290)" | Delete that clause | Fixed at `fees.js:297`. |
| FMIS PL-69 | Where cites the demo | Cite Journal entries; a "Beginning balance" source is still to build | Demo-only evidence. |
| `academic-lms.md:138` | UIS Has 12, Missing 8 | 13 and 7 | Row count. |
| Workbook `plan()` for form rows | "Already an admin setting" | "Upload CBSUA's T-NN when the office sends it" | The admin cannot do it until the file exists. |

## Gaps (not on the matrix)

1. Selection without ratings or documents (merit selection control).
2. Faculty hires become Staff accounts with no Learn teacher access. Two employee numbers per faculty member.
3. Pay starts on the effective date, not the date of assumption; a new hire's record has no TIN, GSIS, PhilHealth or Pag-IBIG number.
4. Holds leave Learn's running grades visible.
5. There is one registrar signatory for all campuses.
6. There are no steps for 10 Configurable rows, so CBSUA cannot "set it during onboarding" without them.
7. "Has" does not mean ready to go live: Academic and Finance are still "not yet", and storage is still JSON (`server/db.js:276`). The matrix needs a one-line note saying so.

## Top 5 actions

1. Fix the `DECLINED` contradictions (UIS-PL-52 and LMS-PL-07) and make UIS-PL-52 Configurable.
2. Downgrade PL-001, 026, 036, 038 and 029 and FMIS PL-34 to Partly, with the reasons above.
3. Put the open hiring defects into the text of PL-018, 021, 022 and 025, and add the Gaps 1–3 rows.
4. Add `HOW_TO` steps for the 10 Configurable rows that have none, and change `plan()`'s text for form-only rows.
5. Fix the stale texts (UIS-PL-11, FMIS PL-69, the UIS summary counts) and add the per-campus registrar question.
