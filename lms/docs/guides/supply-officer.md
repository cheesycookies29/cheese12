---
id: supply-officer
title: The Supply and Property Officer in ATLAS Finance
summary: Keep the CSE price list and consolidate the Annual Procurement Plan, canvass approved purchase requests with requests for quotation (RFQ) and the abstract of quotations, turn them into purchase orders, inspect and accept deliveries (IAR), keep stock and issue requisitions (RIS), book the RSMI and the physical count, and keep the school's property, PAR/ICS, disposals (IIRUP, IIRUSP), the RegSPI and RSPI, and depreciation.
roles: supply
apps: finance
order: 63
---

## Before you start

This guide is for the Supply & Property Officer and the supply office staff. In **ATLAS Finance** you handle procurement (under the New Government Procurement Act, RA 12009), inventory and property, following the COA forms of the Government Accounting Manual:

- **Procurement planning**: the yearly **CSE price list** (common-use supplies and equipment), the offices' **PPMPs** and the **Annual Procurement Plan** (APP) you consolidate from them.
- **Purchase requests** (PR, Appendix 60) from the offices, made from the lines of their PPMP and approved by the head of agency.
- **Requests for quotation** (RFQ) sent to several suppliers, the quotations they send back, and the **abstract of quotations** that names the lowest calculated responsive quotation; the approving officer approves the award.
- **Purchase orders** (PO, Appendix 61), each with its obligation request (ORS/BURS) and **deliveries** on an Inspection and Acceptance Report (IAR, Appendix 62).
- **Stock** on stock cards with FIFO cost, issued on **requisitions** (RIS, Appendix 63) and booked monthly on the **RSMI** (Appendix 64); the **physical count** (RPCI, Appendix 66).
- **Property**: PPE (unit cost of ₱50,000 or more) on a Property Acknowledgment Receipt (PAR), semi-expendable property on an Inventory Custodian Slip (ICS); transfers, returns, disposal (IIRUP for PPE) and monthly depreciation.
- **Semi-expendable property** (COA Circular 2022-004): returns on a Receipt of Returned Semi-expendable Property (RRSP), unserviceable items on an **IIRUSP** (several items on one report), the **RegSPI** (Registry of Semi-expendable Property Issued) and the monthly **RSPI** (Report of Semi-expendable Property Issued).

**Signing in.** Sign in on the ATLAS home page with your Finance account and open **Finance**. Only an administrator creates or changes Finance accounts.

**Your sidebar.** **Your work**, at the top, lists the screens your office uses: the **Dashboard**, **Find a document**, **Document tracking**, the **Card file**, the procurement planning screens, the inventory screens and the property screens. Every other Finance screen is still there to open and read, in the groups below (**Accounts**, **Budget**, **Disbursement**, **Revenue**, **Setup**): choose a group's name to unfold it. ATLAS remembers the groups you keep open, and a number beside a folded group counts what is waiting inside it. **Find a document** opens any document by its number.

**Who does what.** The approving officer approves PRs, awards on abstracts of quotations and POs, the budget office obligates the PO's request (Box B), and the cashier pays the supplier once you have accepted the delivery. The other guides: [Chief Accountant](accountant), [Budget Officer](budget-officer), [Cashier](cashier), [Approving Officer](approver).

> **Tip:** The **?** button at the top of every page opens these guides.

## Walkthrough

Try this with the demo school: sign in as `supply.demo` (password `demo1234`).

1. Open **Finance**. The **Dashboard** is one sheet, **Waiting for you**: **Late** (20 bags of fertilizer still owed on a purchase order, and an order that has no obligation yet), then **Today** (1 requisition to issue, 3 items at or below the reorder point). Below a line, **Sent up, not yet approved** lists your requests and disposal reports with the approving officer. Choose the fertilizer line: a side sheet shows what is owed, the deliveries so far, and the liquidated damages if the rest came today. Press Esc to close it.

![The supply officer's dashboard](supply-officer-dashboard.jpg)

2. Choose **Requisition to issue**. **Requisitions** opens on **To issue**. Open the Registrar's requisition for enrollment period forms. The **In stock** column shows what is on hand.

![A requisition waiting to be issued](supply-officer-ris.jpg)

3. Choose **Issue**. The quantities to issue are filled in (at most what was requested and what is in stock). Check **Received by** and choose **Issue**. The stock cards go down, at FIFO cost.
4. Open **Purchase orders** and open the agricultural supplies PO. It is *Partly delivered* and *Late*: 40 of 60 bags of fertilizer came. The **Deliveries (IAR)** section lists the IAR already accepted.

![A purchase order with a partial delivery](supply-officer-po.jpg)

5. Choose **Inspect and accept delivery**. You would enter the supplier's invoice number and the quantity delivered now; because the PO is late, ATLAS computes liquidated damages. (Close the dialog without saving if you are only looking.)
6. Open **Stock**. Tick **Low stock only** and choose **Show** to see what needs a purchase request. Choose an item for its stock card.

![Stock items with what is on hand](supply-officer-stock.jpg)
7. Open **Property** and open an item. Its property card shows how it was received and to whom it was issued, with the depreciation schedule.

![A property item with its PAR and property card](supply-officer-property.jpg)

8. Open **Inventory reports** to see this month's RSMI.
9. Open **Quotations (RFQ)** and open the RFQ for computer peripherals. It went to four suppliers (**Sent to**); three quoted. Under **Items and quotations**, Metro Naga Trading's UPS price is *Above ABC*.

![An RFQ with the suppliers it went to and their quotations](supply-officer-rfq.jpg)

10. Under **Abstract and orders**, open the abstract of quotations. Bicol Office Depot has the lowest total for the lot and is recommended; the approving officer approved the award, and the PO made from it is a draft, waiting for its obligation request.

![The abstract of quotations with the recommended supplier](supply-officer-abstract.jpg)

11. Open **Disposals (IIRUSP)**. A steel filing cabinet and an LCD projector are on one report, *Waiting for approval* by the approving officer. Open it to see each item's mode of disposal and the inspection.

![A report of unserviceable semi-expendable property waiting for approval](supply-officer-iirusp.jpg)

12. Open **Property reports → RegSPI**. Every ICS issue, return (RRSP), re-issue and disposal of semi-expendable property this year, with each item's balance. **RSPI** shows this month's issues and the entry they made.

## How to…

### Work from your dashboard

1. Open **Finance**. **Waiting for you** lists what the supply office does, in the order it is due: **Late** (purchase orders past their delivery date with something still owed, orders without an obligation), then **Today** (requisitions to issue, stock at or below its reorder point, RFQs past their deadline, depreciation to run).
2. Choose a late purchase order. Its line says how many days it is late and the date it was due (*29 days*, *due 18 November*). The side sheet says the same, what is owed, each delivery, the liquidated damages so far (one tenth of 1% a day, at most 10% of the order) and what was paid on the delivered part. **Receive the delivery** opens the order, where you inspect and accept what came. The other lines open their screen.
3. Below the line, **Sent up, not yet approved** shows your purchase requests, orders and disposal reports, how long each has been where it is now (*16 days*, *since 1 December*), and who has it.
4. On the right: **In the storeroom** (and what the requisition waiting will take), **Quotations** out, and **Coming up** (depreciation, deliveries due; the dates are in gold, and *in 5 days* is in amber for a date in the next 7 days). Under the sheet, each low item's bar is its stock against its reorder point; the items above it fold away.

If you work in more than one finance office, the sheet holds the most urgent lines of all of them, at most two from each office, and **More** links to **All** of each office's lines (a side sheet). The other offices' figures under the sheet fold into **More from your offices**.

### Issue a request for quotation (RFQ)

Canvass the suppliers before you order: small value procurement and the other negotiated modes ask for quotations from at least three suppliers (RA 12009).

1. Open **Purchase requests → Approved** and open the PR.
2. Choose **Prepare RFQ**.
3. Tick the items to canvass. The **ABC** (approved budget for the contract) of each item is the PR's estimated cost.
4. Fill in the **RFQ date**, when **Quotations due** (date and time), the **Mode of procurement**, the place of delivery, the delivery and payment terms and the price validity. Add the **PhilGEPS posting reference** if the RFQ is posted.
5. Choose **Save RFQ**. It is a *Draft*, with its number.
6. Choose **Print RFQ**. The form has no supplier's name: the same form goes to every supplier, who fills in the prices and signs it. It is signed by the BAC Chairperson.
7. Choose **Issue**. The RFQ shows *Open for quotations* and can no longer be changed.

An item can be on one RFQ at a time. While a PR is being canvassed, its PO is made from the abstract of quotations, not from the PR.

The RFQ keeps to the procurement plan:

- **The mode is the plan's.** The mode of procurement must be the one the APP gives the items (the PPMP's, until the year has an approved APP). If the BAC changed the mode, fill in **Change of mode** with the BAC resolution approved by the head, and its date (on or before the RFQ date); it is kept on the RFQ and shown with it. Otherwise amend the APP first.
- **No splitting.** What one APP line buys by Small Value Procurement (or Direct Acquisition) in a year, on all its RFQs and on POs made without an RFQ, cannot go above that mode's ceiling. Procure the whole requirement by the mode it calls for. A cancelled RFQ no longer counts.
- **PhilGEPS posting.** An RFQ by Small Value Procurement whose ABC is above the posting threshold (₱50,000 unless the Chief Accountant changed it under **Finance settings → Taxes & rules**) is posted on PhilGEPS first: give its posting reference before you choose **Issue**.

### Record where the RFQ went and the quotations

1. On the issued RFQ, choose **Record sent to**.
2. Pick the date and how it went (**By hand**, **By email** and so on), tick the suppliers and choose **Record**. Blacklisted suppliers are not listed; add a new supplier in the **Card file** first.
3. When a quotation comes in, choose **Record quotation**. Pick the supplier, the date received and the **Time received** (it starts at the current time; change it for a quotation that came in earlier), and type the unit price for each item (leave blank an item they did not quote). Choose **Record**.

A price above the item's ABC shows *Above ABC*; a quotation received after the deadline (a later day, or the deadline day after the deadline's time) shows *Late*. Both are kept but cannot win. If the BAC finds a quotation not responsive (for example the specifications are not met), choose **Not responsive** under it and give the reason; **Reinstate** reverses it. To correct a quotation, choose **Change** and give the reason. A wrong entry in **Sent to** is struck out with a reason, never deleted.

### Prepare the abstract of quotations

1. After the deadline, open the RFQ and choose **Prepare abstract**.
2. Pick **Per item** (the lowest price for each item; there may be several suppliers) or **Per lot** (the lowest total of the suppliers who quoted every item, within the total ABC). The table shows who wins.
3. If two suppliers quoted the same lowest price, the BAC breaks the tie by drawing lots: pick the winner in the list.
4. Add remarks and choose **Prepare abstract**.

The abstract gets its own number and shows *Waiting for award*; the RFQ is *For award* and takes no more quotations. Choose **Print** for the abstract with the BAC members' signature lines (their names are in Finance settings under **Signatories**). The approving officer approves the award: never someone who prepared the RFQ or the abstract, or recorded or changed a quotation on it. To correct something first, choose **Cancel** on the abstract (with the reason): the RFQ opens again.

### Make the PO from the award

1. Open the awarded abstract and choose **Prepare PO** (one for each supplier when the award is per item).
2. The supplier, the mode, the items, the quantities and the awarded unit prices are filled in. Check the **Kind** and **Account** of each item, the delivery date, fund and office.
3. Choose **Save PO**.

The PO links back to the abstract, the RFQ and the PR. Remove a line to order it later; ATLAS refuses a price other than the awarded one, more than the quantity awarded, and an item not awarded to that supplier.

### Turn a purchase request into a purchase order

1. Open **Purchase requests → Approved** and open the PR.
2. Choose **Prepare PO** (it shows when the PR is not being canvassed on an RFQ). The items and the PR's **APP reference** (the reference numbers of its lines in the APP) come over from the PR.
3. Pick the supplier, the mode of procurement, the delivery date (**Deliver by**), fund, office, place of delivery and payment term.
4. For each item, check the **Kind** (*Supply*, *Semi-expendable*, *PPE* or *Service*) and the **Account**. Supplies come from the stock list. A unit cost of ₱50,000 or more is PPE; below that, semi-expendable.
5. Optionally, enter the quotations under **Abstract of quotations (optional)**.
6. Choose **Save PO**.

The PO orders the PR's lines: a line can order less than the request, at a lower or higher unit price, but ATLAS refuses a line that is not on the PR, more than the quantity requested, or more than the line's estimated cost. It also refuses a mode whose ceiling the order exceeds (Small Value Procurement and Direct Acquisition), a mode other than the one the plan gives the items (unless you fill in **Change of mode** with the approved BAC resolution and its date), an order that would take the line's purchases by that mode above its ceiling for the year, and a blacklisted supplier. You can also choose **New PO** on **Purchase orders** to order without a PR; then type the **APP reference** yourself. Once the year has an approved APP in ATLAS, it must be the reference number of one of its lines (for example *APP-2026-0014*), and the order cannot be more than what is left of that line; it counts against the office's PPMP line like a purchase request.

> **Note:** Nothing is bought outside the approved Annual Procurement Plan (RA 12009). A PR is made from the lines of the office's approved PPMP and cannot go over what is left of a line; its APP reference is filled in from the APP. It prints on the PR and the PO. There is no switch to turn this off; an urgent purchase outside the plan needs an approved amendment of the PPMP and the APP first.

### Keep the CSE price list

The price list holds the year's prices of common-use supplies and equipment. The offices pick from it when they prepare a PPMP, and the price becomes the line's estimated unit cost.

1. Open **CSE price list** and pick the **Fiscal year**.
2. To add one item, choose **New item**, fill in the **Item code**, **Unit**, **Description** and **Price**, and choose **Add**.
3. To change a price, choose **Edit** beside the item. Untick **In use** for an item no longer bought; it is kept on the list but no longer offered.
4. To begin the next year, choose **Start** (next year) **from this list**, which copies the items and prices to the next year; then update the prices.

![The CSE price list for the year](supply-officer-price-list.jpg)

### Load the price list from a file

1. On **CSE price list**, choose **Load a CSV file**.
2. Pick the file: a CSV (saved from Excel or Google Sheets) whose first line names the columns **Item code, Description, Unit, Price**. Optionally type the **Source** (for example *PS-DBM price list, January 2026*). Choose **Check the file**.
3. ATLAS shows what would be added, which prices would change, and the **Lines with errors** (a missing code, a price that is not a number, a code twice in the file). Nothing is loaded yet.
4. Choose **Load … items** to load the good lines. Lines with errors are left out: correct them in the file and load it again.

An item already on the list gets the new price; the others are added. A changed price does not change plans already approved.

### Consolidate the Annual Procurement Plan (APP)

The APP is made from the offices' approved PPMPs; you do not type its lines.

1. Open **Annual procurement plan**. **The offices' PPMPs** shows which offices have an approved plan for the year.
2. Choose **Consolidate the APP**. Pick the **Version** (*Indicative* takes in indicative PPMPs; *Final* takes in Final and later PPMPs only), optionally the **BAC resolution**, and choose **Consolidate**.
3. Open the draft and check the lines by office, and the totals **By mode of procurement** and **By quarter**. If a PPMP is approved in the meantime, choose **Consolidate again**.
4. The approving officer chooses **Approve**. No one who consolidated the APP (you, or anyone who chose **Consolidate again**) can approve it.

![The Annual Procurement Plan and its versions](supply-officer-app.jpg)

Each line has a reference number (for example *APP-2026-0014*) that it keeps from version to version. **Print** gives the plan with its signature lines, and **CSV** a file for a spreadsheet.

![The lines of the APP, by office](supply-officer-app-lines.jpg)

### Amend the APP after a PPMP changes

When an office's amended or supplemental PPMP is approved, you are told on the bell, and **Annual procurement plan** shows in the sidebar that an amendment is due.

1. Open **Annual procurement plan** and choose **Consolidate an amendment**.
2. Pick the **Version** (*Amended* or *Supplemental*), give the **Reason for the amendment** and choose **Consolidate**.
3. Check what changed from the last version and have the approving officer approve it.

The approved APP stays in force until the amendment is approved, and every version is kept under **Versions**. Until then, the office cannot request the lines that are new in its PPMP.

### Request the PO's obligation

1. On the draft PO, choose **Request obligation**.
2. For each allotment class on the order, pick the allotment to charge, and choose **Send to the budget office**.

The ORS/BURS groups the PO's object codes. Once the budget office obligates it (Box B), the approving officer can approve the PO. If the fund has no allotment of that class with a balance, the dialog says so: ask the budget office. The request carries the PO's office; when the budget office has distributed the allotment to the offices, Box B also checks that office's share, and refuses the request until the share covers it. Whoever prepared the order does not approve it, an administrator included.

### Inspect and accept a delivery (IAR)

1. Open the approved PO and choose **Inspect and accept delivery**.
2. Enter the date accepted, the supplier's invoice number and date, and who inspected it.
3. Enter the quantity **Delivered now** for each item (property in whole units).
4. Choose **Accept delivery**.

Supplies go into stock, each unit of property is registered, and the payable to the supplier is booked. A partial delivery leaves the PO *Partly delivered*. If the delivery is late, liquidated damages of 1/10 of 1% a day of the late items (up to 10% of the contract) are computed and offered as a deduction on the voucher. Print the IAR with the **IAR** button.

The obligation must cover what you accept. If the budget office reduced it because the rest was not expected, ATLAS says so: ask them to increase it (**Obligations → Adjust**), then accept the delivery.

**Accepted by mistake?** Ask the Chief Accountant to cancel the IAR (**Cancel…** beside it on the purchase order). What was received leaves the stock and the property register, and you accept the delivery again as it should be. It is refused once any of it was issued or put on a voucher.

### Attach the papers to a PR, PO or IAR

1. Open the purchase request or purchase order. Under **Attachments**, choose **Add file**, pick what it is (*Abstract of quotations or canvass*, *Technical specifications*…) and the file, and choose **Add file**.
2. For an IAR, open the PO and choose the IAR under **Later documents**. Its page has the same **Routing** and **Attachments**: add the supplier's invoice and the delivery receipt there.

![An IAR's routing and files, with the PO's and PR's files below](supply-officer-iar-files.jpg)

The voucher that pays the delivery shows these files read-only, grouped by document, so the accounting office and the cashier see them without asking. A file added by mistake is removed while its document is a draft; afterwards it is marked superseded with the reason (an IAR is never a draft). Under **Routing**, say **Received…** when papers reach the Supply and Property Office or the Inspection Committee, and **Forward…** them to the next office; **Document tracking** shows where everything is.

### Add a stock item

1. Open **Stock** and choose **New item**.
2. Enter the stock number, unit, description, inventory account and reorder point, and choose **Add**.

The inventory account cannot be changed once the item has moved. Untick **In use** to retire an item.

### Issue a requisition

1. Open **Requisitions → To issue** and open the RIS.
2. Choose **Approve** if your office approves first, or go straight to **Issue**.
3. Adjust the quantities if stock is short, fill in **Received by**, and choose **Issue**.

Offices and employees file requisitions through **Supply & purchase requests** in their own Finance self-service; you can also choose **New requisition**. A requisition you filed yourself is approved and issued by another supply officer or an administrator, not by you.

Supplies are issued only from what had arrived by the date of issue. For an earlier date, ATLAS says how much was there on that day.

### Book the RSMI

1. Open **Inventory reports** (the **RSMI** tab), pick the month and choose **Show**.
2. If some issues are not yet booked, choose **Book … issues (JEV, fund …)**.

Each issue is charged to the fund that bought the stock (the **Fund** column), with one entry for each fund. The entry charges the month's issues to expense by office (Dr expense / Cr inventory). The **Recapitulation** shows the entry.

![The RSMI for the month](supply-officer-rsmi.jpg)

### Record the physical count of inventories

1. Open **Inventory reports → Physical count (RPCI)**, set **As of** and choose **Show**. **Print** gives the count sheet.
2. After the count, type each counted quantity under **Per count**. Items left blank are taken as matching the stock card.
3. Choose **Record the count…**.

Shortages are booked as a loss of assets and overages as miscellaneous income, in the fund that bought the item. Record the count as of the latest stock movement or later.

### Issue, transfer and return property

1. Open **Property**, pick **Property, plant and equipment** or **Semi-expendable**, and open the item.
2. **Issue (PAR)** or **Issue (ICS)**: pick the custodian (an employee or accountable officer card), office, location and date, and choose **Issue**. Choose **Print PAR** or **Print ICS** for the signed copy.
3. **Transfer**: pick the new custodian and give the reason (PTR/ITR).
4. **Return**: pick the condition (*Serviceable*, *Unserviceable*, *For repair*).

Each issue, transfer or return is dated today or earlier, and not before the item was acquired or the last entry on its property card (the registers read the card in date order). Issuing semi-expendable property charges it to expense (COA Circular 2022-004). A return of semi-expendable property gets a Receipt of Returned Semi-expendable Property (**RRSP**) number, shown on the property card. Issuing it again later is a **re-issue** on a new ICS; it is not charged to expense again. The employee sees what is in their custody under **My accountabilities**. Use **Register existing property** only for property already in the books; new purchases are registered when their delivery is accepted.

### Dispose of property (IIRUP)

Disposal takes two people (COA Circular 2022-004): you report the property as unserviceable, and the approving officer approves the disposal. This is for property, plant and equipment; semi-expendable property goes on an IIRUSP (next section).

1. Book depreciation through the previous month first. Issued property is returned to the supply office first (**Return**).
2. Open the item and choose **Report for disposal (IIRUP)**.
3. Pick the mode of disposal, say who inspected it (the inspection officer or committee), add the appraised value, remarks and date, and choose **Report for disposal**. The IIRUP gets its number now.
4. The item shows *Reported for disposal, waiting for approval*, and the approving officer is told. **Withdraw** takes the report back.

Nothing comes off the books until the disposal is approved. Then the asset and its accumulated depreciation come off the books. For unserviceable property, whatever the mode (destruction, sale), the book value is an impairment loss; the money from a sale is income when the cashier issues its O.R. (Sale of Unserviceable Property). A transfer without cost to another agency is not a loss: the book value goes against Accumulated Surplus/(Deficit). If the approver does not approve it, the reason shows on the property card.

### Report unserviceable semi-expendable property (IIRUSP)

Several unserviceable items go on one Inventory and Inspection Report of Unserviceable Semi-expendable Property, with one number. As for PPE, it takes two people: you report, and the approving officer approves.

1. Return each item to the supply office first (**Return**, condition *Unserviceable*).
2. Open **Disposals (IIRUSP)** and choose **New IIRUSP**. (From an item's page, **Report unserviceable (IIRUSP)** opens the same form with that item ticked.)
3. Tick the items. One report is for one fund cluster.
4. For each item, pick the **Mode of disposal**: *Destruction*, *Sale at public auction*, *Sale through negotiation (private sale)*, *Transfer without cost to another agency*, or *Others* (type it, for example a donation). Add the appraised value and remarks if you have them.
5. Fill in **Inspected by** and **Date inspected** (the inspection officer or committee), check the accountable officer, designation and station, and choose **Report for disposal**.

The report gets its number and shows *Waiting for approval*; the approving officer is told. Nothing comes off the books until it is approved. While it waits, **Take off** removes one item (with the reason) and **Withdraw report** takes back the whole report. The report and its number are kept, marked withdrawn.

![A new IIRUSP: tick the items and pick each one's mode of disposal](supply-officer-iirusp-new.jpg)

Once it is approved, the items come off the books. Items already issued were expensed when issued and post nothing; an item never issued is written off as an impairment loss on inventories (transferred to another agency: against Accumulated Surplus/(Deficit)). Then:

1. After the disposal is carried out, open the report and choose **Record the disposition**: the date, who witnessed it, and for each item sold the official receipt number and amount. The O.R. must be one the cashier issued in ATLAS for the same fund, for *Sale of Unserviceable Property*, and the items sold on one O.R. cannot add up to more than it shows for that. To correct a disposition already recorded, choose it again and give the **Reason for the change**: the earlier one is kept under **Earlier dispositions** and in the audit trail.
2. Choose **Print IIRUSP**. It prints on A4 landscape with the request, the inspection certificate and the witness's certificate. A report not yet approved prints *Waiting for approval: not yet approved* at the top.

### Print the RegSPI and the RSPI

The **RegSPI** (Registry of Semi-expendable Property Issued) is kept per fund cluster and, if you want, per value class (high value from ₱5,000) and account.

1. Open **Property reports → RegSPI**. Pick the fund, the value class, the account and the period, and choose **Show**.
2. Each row is one unit: the ICS issue, the return (RRSP), the re-issue or the disposal (IIRUSP), with the office and officer and the item's balance. A transfer (ITR) is a return and a re-issue on one row. The last row gives the totals and what is still with end users at the end of the period.
3. Choose **Print** or **CSV**.

![The RegSPI with issues, returns and re-issues](supply-officer-regspi.jpg)

The **RSPI** (Report of Semi-expendable Property Issued) is the month's list for the accounting office:

1. Open **Property reports → RSPI**, pick the fund and the month, and choose **Show**.
2. The first part lists each ICS issued that month. The **Recapitulation** shows the entry the issues made (Dr semi-expendable expense / Cr semi-expendable inventory) with the JEV numbers. Re-issues and property expensed before ATLAS are listed with no entry.
3. A green note says the report agrees with the ledger. If it does not, check the issues' journal entries with the accountant.
4. Choose **Print** (you certify it; the accounting staff sign *Posted by*) or **CSV**.

![The RSPI for the month, with its recapitulation](supply-officer-rspi.jpg)

### Book depreciation

1. Open **Depreciation**, pick the month under **Through** and choose **Preview**.
2. Choose **Book ₱… through …**.

One entry is posted per fund, with lines for each PPE class (Dr depreciation expense / Cr accumulated depreciation). Months not yet booked are caught up. Only a month that has ended can be booked. Depreciation is straight-line: (cost − 5% residual) ÷ the useful life in months.

### Print the property count reports

1. Open **Property reports**, pick **PPE** (RPCPPE) or **Semi-expendable**, the fund and the date, and choose **Show**.
2. Choose **Print**. The report lists property by account with blank **Per count** and **Shortage / overage** columns and the inventory committee's signature lines.

The **RegSPI** and **RSPI** tabs on the same screen are described above.

## Screens at a glance

The middle column says where each screen is in your sidebar: under **Your work** at the top, or in a group that you unfold by choosing its name.

| Screen | In the sidebar | What it is for |
|---|---|---|
| Dashboard | Your work | **Waiting for you**, in the order it is due: late purchase orders (with liquidated damages), orders without an obligation, requisitions to issue, stock at the reorder point, RFQs past their deadline, depreciation not yet booked; what you sent up; the storeroom, quotations and dates coming up |
| Find a document | Your work | Type a PR, RFQ, abstract, PO, IAR, RIS, property, PAR/ICS or IIRUSP number, or a supplier's name |
| Document tracking | Your work | Where each PR, PO and IAR is now and how long each office kept it; the ones sent to your office not yet received; the 300 held longest, with how many match in all (the CSV has them all) |
| Card file | Your work | Suppliers, employees and officers who hold property. Blacklisting a supplier, and changing a card's name, TIN, tax or bank details, is done by the Chief Accountant |
| Journal entries | Accounts | The books (view); the newest 300, with how many there are in all (search or filter for older ones) |
| Ledgers | Accounts | One account's ledger (view) |
| Trial balance | Accounts | Per fund (view) |
| Financial statements | Accounts | The statements (view) |
| Bank reconciliation | Accounts | The accountant's reconciliations (view) |
| Chart of accounts | Accounts | Inventory, property and expense accounts |
| Budget & allotments | Budget | Allotments and their balances (view) |
| Obligations | Budget | The obligation requests your POs send; the newest 300, with how many there are in all (search for older ones) |
| Budget reports | Budget | Budget office reports (view) |
| Plan vs budget | Budget | Each office's PPMP beside its allocation, what it has requested and what is obligated (view) |
| Realignments | Budget | Budget moved from one line to another, each on its own document (view) |
| PPMP | Your work | The offices' procurement plans and their versions; you can prepare or correct a draft for an office (then you do not approve that version, nor would anyone else who changed it) |
| Annual procurement plan | Your work | Consolidate the APP from the approved PPMPs, and its amendments; print it |
| CSE price list | Your work | The year's prices of common-use supplies and equipment: add, edit, load from a CSV file |
| Purchase requests | Your work | PRs from the offices; **Prepare PO** on an approved one |
| Quotations (RFQ) | Your work | Requests for quotation, where they went, the quotations, the abstract of quotations; **Prepare PO** on an awarded abstract |
| Purchase orders | Your work | POs, their obligation and deliveries (IAR); the newest 300, with how many there are in all (search by PO no. or supplier for older ones) |
| Requisitions | Your work | RIS to approve and issue |
| Stock | Your work | Stock items and stock cards |
| Inventory reports | Your work | RSMI and the physical count (RPCI) |
| Property | Your work | The register of PPE and semi-expendable property; issue, transfer, return, dispose |
| Depreciation | Your work | Preview and book monthly depreciation |
| Property reports | Your work | RPCPPE, the count of semi-expendable property (RPCSP), the RegSPI and the RSPI |
| Disposals (IIRUSP) | Your work | Report unserviceable semi-expendable property, several items on one report; record the disposition |
| Disbursement vouchers | Disbursement | Payments to suppliers (view); the newest 300, with how many there are in all (search for older ones) |
| LDDAP-ADA | Disbursement | ADA payments (view) |
| Unreleased checks | Disbursement | Checks not yet received by the payee (view) |
| Cash advances | Disbursement | Outstanding advances (view) |
| Taxes withheld | Disbursement | Taxes withheld from suppliers (view) |
| Official receipts | Revenue | Collections (view) |
| Collections & deposits | Revenue | Reports of collections (view) |
| Accountable forms | Revenue | O.R. booklets (view) |
| Revenue monitoring | Revenue | Collections against targets (view) |
| Finance audit log | Setup | Who did what in Finance |
| My accountabilities | Me | Property in your own custody and your own cash advances |

## Questions

**Why can't I approve the PO?** The approving officer approves it, and only after its ORS/BURS is obligated.

**Why can't I accept a delivery?** Only an approved PO (or one partly delivered) receives deliveries, and never more than what is left on the order.

**PPE or semi-expendable?** It depends on the unit cost: ₱50,000 or more is PPE (COA Circular 2022-004); below that is semi-expendable, classed high- or low-value at ₱5,000. The thresholds are in Finance settings.

**Why can't I dispose of this item?** Depreciation must be booked through the month before the disposal, and issued property is returned first. You report the disposal; someone else approves it.

**PPE on an IIRUP, semi-expendable property on an IIRUSP?** Yes. COA Circular 2022-004 has its own report for semi-expendable property, with several items on one report. PPE stays one item per IIRUP.

**Why can't I approve the IIRUSP from one item's page?** An IIRUSP is approved as a whole, on the report. A report of a single item can be approved from the item.

**Why does the RegSPI show one row per chair?** ATLAS keeps property one record per unit, each with its own property number, so each unit has its own row and balance (0 or 1).

**Why is an issue on the RSPI with no JEV?** It was already charged to expense: a re-issue after a return, or property registered as already expensed before ATLAS.
**Why can't an office file a purchase request?** It has no approved PPMP for the year, the plan is still *Indicative*, or the request is over what is left of a line. The office prepares or amends its PPMP under **PPMP**; this cannot be switched off.

**An office's line is in its PPMP but ATLAS says it is not in the APP.** The PPMP was amended after the APP was approved. Consolidate an amendment of the APP and have it approved.

**Does a new price change the approved plans?** No. A price is copied to the PPMP line when the line is made. Approved plans keep their estimates; a new version can take the new price.

**Why can't I approve the APP?** The approving officer approves it, never the person who consolidated it.

**Why can't I make the PO for more than the PR?** The approved purchase request is the approved budget for the purchase. Have the office amend the request first.

**Which fund is stock charged to?** The fund of the purchase order that brought it. An item bought from two funds is issued oldest delivery first, and the RSMI and the count post an entry for each fund.

**Can someone approve their own purchase request?** No. A PR is approved by the approving officer, never by its requester.

**Why is there no supplier on the RFQ?** An RFQ is sent to many suppliers (or posted), so the form leaves the supplier's name for each of them to fill in. ATLAS records who it was sent to, when and how, and each quotation names its supplier, so the canvass can be shown to the auditor.

**ATLAS says "The RFQ is not recorded as sent to …".** Record where the RFQ went (**Record sent to**) before you record that supplier's quotation. If the RFQ was posted on PhilGEPS, give the posting reference on the RFQ: a supplier who answered the posting may then quote.

**Why can't this quotation win?** It is above the ABC (for the item, or in total for a lot), it came after the deadline, or the BAC marked it not responsive. Per lot, the supplier must also quote every item.

**ATLAS says the plan "gives … as its mode of procurement".** The RFQ or PO uses another mode than the APP line (or the PPMP line). Use the planned mode; or, if the BAC changed the mode and the head approved it, record the **Change of mode** (the resolution and its date); or have the APP amended.

**ATLAS says "A requirement is not split into smaller purchases".** Earlier RFQs and POs by the same mode already bought part of the same APP line this year, and this one takes the total above the mode's ceiling. Procure the rest by the mode the whole requirement calls for (for example competitive bidding).

**ATLAS says "post it on PhilGEPS first".** The RFQ is by Small Value Procurement and its ABC is above the posting threshold. Post it on PhilGEPS, choose **Edit**, give the **PhilGEPS posting reference**, and issue it.

**ATLAS says "Small value procurement asks for at least 3".** The RFQ is recorded as sent to fewer than three suppliers. Record the others, or the PhilGEPS posting. It is a warning: the abstract notes it.

**Why can't I make the PO from the purchase request?** The PR is being canvassed on an RFQ. Make the PO from the awarded abstract, or cancel the RFQ (with the reason) first.

**No responsive quotation: what now?** Cancel the RFQ with the reason (for example *Failure of the canvass*). Its number is kept. The PR's items can then go on a new RFQ.
