"""
manual_data_features.py - Cleaned, Non-Technical User Manual Feature Catalog
Exact UI labels, zero technical jargon/APIs, explicit notification distinctions,
and complete screenshot specifications.
"""

FEATURES_DATA = [
    {
        "id": "3.1",
        "name": "Dashboard & Daily Work Cockpit",
        "module": "Module 01: Dashboard",
        "purpose": "Serves as your daily home screen. Provides a quick summary of your daily tasks, calls to make, new incoming leads, reminders, and overall team activity tailored to your role.",
        "who_can_access": "All employees (Sales Engineers, Service Engineers, Sales Managers, Branch Heads, State Heads, Accounts, Production, Support, Sub Marketers, and Super Admin). Each person sees figures relevant to their assigned branch or territory.",
        "where_to_click": "Click '01 Dashboard' in the left-hand navigation sidebar.",
        "steps": [
            "Log in to Technopac CRM using your corporate email and password.",
            "Look at the top of the screen to verify today's date greeting and your active branch.",
            "Review the summary stat cards: 'New Leads Today', 'Calls Made Today', 'Reminders Due Today', 'Overdue Calls', 'Follow-ups Due', and 'Quotations Pending'.",
            "Check the 'My Priority Work' card on the left for urgent callbacks, overdue tasks, or quotes awaiting action.",
            "View the 'Enquiry Source Mix' chart to see where today's customer enquiries came from (Website, WhatsApp, IndiaMART, JustDial, etc.).",
            "Review the 'Needs Attention' panel on the right for critical alerts or customer delays.",
            "Click on any summary card to jump directly to that filtered list of records."
        ],
        "image": r"c:\Users\91944\tp_crm\super_admin_dashboard.png",
        "caption": "Figure 3.1: Main Dashboard showing Daily Stat Cards, Priority Work List, and Enquiry Source Mix.",
        "fields": [
            ("New Leads Today", "Number of new packaging machine enquiries received today in your territory.", "e.g., 8 leads"),
            ("Calls Made Today", "Total customer phone calls logged by you today (or by your team for managers).", "e.g., 24 calls"),
            ("Reminders Due Today", "Scheduled customer callbacks and follow-up tasks due today.", "e.g., 5 reminders"),
            ("Overdue Calls", "Follow-up calls whose scheduled time has passed without being logged.", "e.g., 2 calls (Action urgently)"),
            ("Quotations Pending", "Active quotations currently awaiting management sign-off or customer response.", "e.g., 14 quotations"),
            ("Enquiry Source Mix", "Breakdown of customer enquiries by marketing channel.", "Website, WhatsApp, IndiaMART, etc.")
        ],
        "after_submission": "The dashboard updates automatically as you and your colleagues log calls, create quotes, and record payments throughout the workday.",
        "notifications": "Scheduled Background Sweep: The unread notification counter badge in the left sidebar next to '09 Notifications' updates as alerts arrive or scheduled sweeps run.",
        "rules": "Start every morning shift (09:00 AM) by checking 'My Priority Work' to complete overdue calls before starting new prospecting."
    },
    {
        "id": "3.2",
        "name": "Capturing New Enquiries (Customer Inquiries)",
        "module": "Module 02: Enquiries",
        "purpose": "Used by sales and support staff to manually register a new customer inquiry received over the phone, via walk-in, at a trade show exhibition, or from a business card.",
        "who_can_access": "Sales Engineers, Sales Managers, Branch Heads, Support Team, Sub Marketers, and Super Admin.",
        "where_to_click": "Click the amber '+ New Enquiry' button in the top navigation bar, or open '02 Enquiries' in the sidebar and click '+ New Enquiry'.",
        "steps": [
            "Click the amber '+ New Enquiry' button at the top of your screen.",
            "In the 'New Enquiry' popup form, enter the customer's full Contact Name and Company / Factory Name.",
            "Enter the customer's primary 10-digit Mobile Phone number and official Email address.",
            "Select the Enquiry Source from the dropdown (e.g., 'Website / Forms', 'WhatsApp', 'Phone Call', 'IndiaMART', 'JustDial', 'Dealer / Distributor').",
            "If 'Dealer / Distributor' was selected, choose the registered dealer from the partner list.",
            "Select the Product / Category required (e.g., 'Auto Pouch Packing Machine', 'Filling Machine', 'Capping Machine', 'Carton Sealer').",
            "Select the customer's Operating State (Karnataka, Telangana, Andhra Pradesh, Tamil Nadu, Kerala) and enter their City.",
            "In the 'Notes' field, enter packaging requirements (e.g., product type, pouch size, output speed).",
            "Click the 'Capture Enquiry' button to save."
        ],
        "image": r"c:\Users\91944\tp_crm\super_admin_enquiries.png",
        "caption": "Figure 3.2: Enquiries List View displaying customer pipeline status badges, response timers, and '+ New Enquiry' button.",
        "fields": [
            ("Customer Name", "Full name of the customer's primary business contact or buyer.", "e.g., Rajesh Kumar (Mandatory)"),
            ("Company", "Registered business, factory, or mill name.", "e.g., Evergreen Spices Pvt Ltd"),
            ("Phone", "10-digit mobile contact number. The system checks if this number was entered in the last 30 days.", "e.g., 9876543210 (Mandatory)"),
            ("Email", "Official corporate email address for sending quotations.", "e.g., rajesh@evergreenspices.com"),
            ("Enquiry Source", "How the customer discovered Technopac.", "Website, Phone Call, WhatsApp, IndiaMART, Dealer"),
            ("Product / Category", "Specific packaging equipment line required by the customer.", "Auto Pouch Packing Machine (Mandatory)"),
            ("State & City", "Geographic location of the customer's packaging factory.", "Karnataka / Bangalore (Mandatory)"),
            ("Notes", "Packaging details: product name, pouch dimensions, target filling weight, desired speed.", "e.g., 500g spice pouches, 45 bags/min")
        ],
        "after_submission": "The system assigns an inquiry number (e.g., ENQ-0042), routes the enquiry to the right sales engineer, and starts a response countdown clock (e.g., 4 hours).",
        "notifications": "Immediate Event-Triggered Notification: When an enquiry is captured and assigned, the assigned Sales Engineer receives an immediate notification in their '09 Notifications' inbox.",
        "rules": "Entering a mobile phone number that was already registered in the past 30 days shows a duplicate notice linking to the existing enquiry to prevent two reps from calling the same buyer."
    },
    {
        "id": "3.3",
        "name": "Lead Routing & Category-Aware Auto-Assignment",
        "module": "Module 02: Enquiries",
        "purpose": "Automatically assigns incoming machinery enquiries to the most appropriate Sales Engineer based on customer state, city, and specialized machine category knowledge.",
        "who_can_access": "Super Admin configures the assignment rules; State Heads and Sales Managers can review or manually reassign leads.",
        "where_to_click": "Automatic on every new enquiry; manual reassignments are handled via '10 State Panel' or within the 'Lead Actions' popup.",
        "steps": [
            "A new customer enquiry arrives into the CRM (via web form, WhatsApp, or manual entry).",
            "The system checks the enquiry's State (e.g., Karnataka) and Product Category (e.g., Auto Pouch Packing Machine).",
            "The system identifies active Sales Engineers who are assigned to that state and product category.",
            "The system checks each engineer's current workload to make sure they have not exceeded their daily call capacity (e.g., maximum 10 pending calls).",
            "The enquiry is automatically assigned to the available engineer with the fewest open calls.",
            "If all territory engineers are currently at maximum capacity, the enquiry is marked 'Unassigned' and placed on the State Head's State Panel for manual dispatch."
        ],
        "image": None,
        "placeholder": {
            "title": "Lead Auto-Assignment Rules & Capacity Configuration",
            "page_nav": "Sidebar -> 16 Super Admin -> Platform Settings -> Call Assignment Rules",
            "exact_screen": "Call Assignment Rules & Workload Limits Configuration Screen",
            "what_to_capture": "Workload limits panel showing Maximum Pending Calls limit (10), No-Connect Retry attempts, and State/Product matching rules.",
            "role_required": "Super Admin",
            "credentials_required": "None — Standard internal CRM configuration screen"
        },
        "fields": [
            ("State Matching", "Ensures enquiries in Karnataka go to Karnataka sales reps, Tamil Nadu to Tamil Nadu, etc.", "Karnataka, Tamil Nadu, Telangana, etc."),
            ("Product Specialization", "Routes pouch packing machine enquiries to pouch packaging specialists.", "Auto Pouch Packing, Filling, Capping"),
            ("Workload Capacity Cap", "Maximum open calls a rep can hold before the system routes leads to another rep.", "Default: 10 pending calls"),
            ("Least-Loaded Routing", "Ensures leads are shared fairly across active team members.", "Automatic fair distribution")
        ],
        "after_submission": "The lead status changes from 'New' to 'Assigned', the rep's name appears as the Lead Owner, and the response SLA countdown begins.",
        "notifications": "Immediate Event-Triggered: When a lead is assigned, the assigned Sales Engineer receives an immediate 'Lead Routed' notification. Scheduled Background Sweep: If all territory reps are at capacity or the response target breaches, periodic background sweeps identify the delayed lead and alert the State Head.",
        "rules": "Sales Engineers whose status is set to 'On Break' or 'Offline' are automatically skipped by the auto-assignment system to prevent customer delays."
    },
    {
        "id": "3.4",
        "name": "Enquiry 360 & Customer Profile (Lead Actions)",
        "module": "Module 02: Enquiries",
        "purpose": "A complete 360-degree customer details window showing phone number, past call notes, visit records, technical specifications, quotations, and order progress in one place.",
        "who_can_access": "Sales Engineers, Sales Managers, Branch Heads, State Heads, Support Team, and Super Admin.",
        "where_to_click": "In '02 Enquiries', click directly on any customer row, or click the 'Actions' button on the right.",
        "steps": [
            "Open '02 Enquiries' from the left-hand navigation sidebar.",
            "Locate the customer enquiry using the search bar (search by customer name, phone number, company, or enquiry ID).",
            "Click on the enquiry row to open the 'Lead Actions' popup window.",
            "Review customer contact details on the left (phone number, email, source channel, machine category).",
            "Use the top tabs to switch views: 'Overview', 'Technical Data', 'Quotations', 'Orders', and 'AMC / Service'.",
            "Under 'Overview', view the complete chronological activity timeline of every previous call and note.",
            "Click the 'x' in the upper-right corner or click 'Close' at the bottom to exit."
        ],
        "image": r"c:\Users\91944\tp_crm\fix_modal_scroll_verify.png",
        "caption": "Figure 3.4: Lead Actions (Enquiry 360) popup displaying customer contact details, call remarks form, and activity history.",
        "fields": [
            ("Enquiry ID", "System reference number for this inquiry.", "e.g., ENQ-0042 (Generated automatically)"),
            ("Customer Stage", "Current position in the sales pipeline.", "New, Assigned, Contacted, Quoted, Won, Lost"),
            ("Response SLA Timer", "Hours and minutes left to make the first customer call.", "Green (On time), Red (Breached)"),
            ("Activity Timeline", "Chronological history of all telephone calls, emails, visits, and quotations.", "Visible in the Overview tab")
        ],
        "after_submission": "Reviewing customer details does not alter data. Any changes made inside specific tabs are saved immediately.",
        "notifications": "None for viewing. Actions taken inside the window trigger their own respective notifications.",
        "rules": "Frontline sales representatives can only open customer profiles that belong to their own assigned territory or customer accounts."
    },
    {
        "id": "3.5",
        "name": "Logging Call Outcomes & Dispositions",
        "module": "Module 02: Enquiries",
        "purpose": "Used by sales representatives to record the outcome of every customer phone call, update the lead status, stop the response SLA timer, and schedule next actions.",
        "who_can_access": "Sales Engineers, Sales Managers, Branch Heads, and Super Admin.",
        "where_to_click": "Open the customer's 'Lead Actions' popup -> scroll to the 'Call Remarks' section.",
        "steps": [
            "Check the left sidebar and ensure your presence status is set to 'Active'.",
            "Open the 'Lead Actions' popup for the customer you are calling.",
            "Under 'Call Remarks', click the 'Select call outcome…' dropdown and choose the outcome:",
            "  • 'Quotation Requested': Customer wants a formal price quote (changes status to Contacted).",
            "  • 'Interested — Follow Up': Customer interested; requires a callback (prompts for date and time).",
            "  • 'Busy — Call Back Later': Customer is in a meeting or busy; requires callback.",
            "  • 'RNR (Ring No Response)': Phone rang without answer.",
            "  • 'Switched Off' / 'Not Reachable': Phone unserviceable or out of coverage.",
            "  • 'Not Interested': Customer declined equipment purchase.",
            "  • 'Wrong Number': Invalid contact number (marks enquiry as Lost).",
            "If you selected an outcome requiring follow-up, select the scheduled Callback Date and Time.",
            "In the 'Sales Person Remarks' box, write clear notes summarizing your conversation.",
            "Click the blue 'Save Call Outcome' button."
        ],
        "image": None,
        "placeholder": {
            "title": "Call Disposition Selection & Remarks Form",
            "page_nav": "Sidebar -> 02 Enquiries -> Click Enquiry Row -> Call Remarks Section",
            "exact_screen": "Call Remarks Section within the Lead Actions Popup",
            "what_to_capture": "Call outcome dropdown showing Quotation Requested, Interested, Busy, RNR options, callback date/time selector, remarks textarea, and Save Call Outcome button.",
            "role_required": "Sales Engineer / Sales Manager",
            "credentials_required": "None — Standard internal CRM feature"
        },
        "fields": [
            ("Call Outcome", "Standardized customer conversation outcome.", "Quotation Requested, Interested, Busy, RNR, Switched Off, Not Interested, Wrong Number"),
            ("Callback Date & Time", "Agreed date and time for the next phone call (mandatory for follow-ups).", "Select date and time"),
            ("Sales Person Remarks", "Detailed conversation notes regarding buyer requirements, budget, or objections.", "e.g., Customer needs 500g pouch machine; sending quote this afternoon")
        ],
        "after_submission": "Stops the first-contact SLA countdown clock, updates lead status to 'Contacted', increments your daily 'Calls Made Today' count, and logs the call in the history timeline.",
        "notifications": "Immediate Event-Triggered: Saving the call outcome immediately updates the customer timeline. Scheduled Background Sweep: If a callback was scheduled, the system evaluates it during periodic background sweeps and alerts you when due.",
        "rules": "You must have your status set to 'Active' to log a call. Choosing 'Wrong Number' automatically marks the inquiry as Lost."
    },
    {
        "id": "3.6",
        "name": "Scheduling Callbacks & Reminder Alarms",
        "module": "Module 02: Enquiries / Module 03: Employee Actions",
        "purpose": "Sets an exact date and time alarm for calling a customer back, ensuring promised customer follow-ups are never forgotten.",
        "who_can_access": "Sales Engineers, Sales Managers, Branch Heads, and Support Team.",
        "where_to_click": "Inside 'Lead Actions' popup when selecting a follow-up call outcome, or in '03 Employee Actions' by clicking '+ Add Follow-up'.",
        "steps": [
            "In the customer's 'Call Remarks' section, select 'Interested — Follow Up' or 'Busy — Call Back Later'.",
            "A 'Reschedule Call At' section will appear.",
            "Click the 'Date' field and choose the agreed calendar date.",
            "Click on the interactive clock dial to select the Hour and Minute, then click 'AM' or 'PM'.",
            "Write the specific purpose of the callback in the 'Sales Person Remarks' box (e.g., 'Confirm electrical power capacity with customer plant electrician').",
            "Click 'Save Call Outcome'.",
            "The callback is now registered and will appear on your Dashboard under 'Reminders Due Today' on that morning."
        ],
        "image": None,
        "placeholder": {
            "title": "Interactive Callback Clock Dial & Date Picker",
            "page_nav": "02 Enquiries -> Lead Actions Popup -> Call Remarks -> Reschedule Call At",
            "exact_screen": "Interactive Clock Face & Date Selection Widget",
            "what_to_capture": "Clock face showing hour hand, minute hand, AM/PM toggle buttons, date selector, and remarks field.",
            "role_required": "Sales Engineer",
            "credentials_required": "None — Standard internal CRM feature"
        },
        "fields": [
            ("Callback Date", "The calendar date on which you must call the customer.", "Select tomorrow or agreed date (Mandatory)"),
            ("Callback Time", "Exact hour and minute for the call alarm.", "e.g., 10:15 AM (Mandatory)"),
            ("Action Notes", "Specific topics or questions to cover during the call.", "e.g., Review quotation discount with Managing Director")
        ],
        "after_submission": "Saves the scheduled time to the enquiry and creates a follow-up task on your task board.",
        "notifications": "Scheduled Background Sweep: The system runs periodic background sweeps that identify callbacks due within the upcoming hour and deliver reminder alerts to the assigned representative.",
        "rules": "You cannot select a callback time in the past. If a callback lapses past its scheduled time without being completed, it turns red and is flagged as an 'Overdue Call'."
    },
    {
        "id": "3.7",
        "name": "Managing Daily Follow-ups (Employee Actions)",
        "module": "Module 03: Employee Actions",
        "purpose": "An organized daily task list displaying all scheduled customer telephone calls, factory site visits, meetings, and emails in order of urgency.",
        "who_can_access": "Sales Engineers, Sales Managers, Branch Heads, Support Team, and Super Admin.",
        "where_to_click": "Click '03 Employee Actions' in the left-hand navigation sidebar.",
        "steps": [
            "Open '03 Employee Actions' from the sidebar.",
            "Review your tasks sorted by urgency: Overdue (red), Due Today (amber), and Upcoming (blue).",
            "To schedule a new ad-hoc follow-up: Click the '+ Add Follow-up' button in the top-right corner.",
            "Select the customer Lead, Task Type ('Call', 'Meeting', 'Site Visit', 'Email', 'WhatsApp'), Due Date, and Due Time.",
            "Enter comments describing what needs to be done and specify the Next Action.",
            "Click 'Add Task'.",
            "To mark a task finished: Click the green 'Done' button next to that task row and confirm."
        ],
        "image": None,
        "placeholder": {
            "title": "Employee Actions Daily Task Board",
            "page_nav": "Sidebar -> 03 Employee Actions",
            "exact_screen": "Daily Follow-up Tasks Master Table",
            "what_to_capture": "Task board displaying Customer Name, Task Type badge (Call/Meeting/Visit), Due Date & Time, Comments, Next Action, and green 'Done' action button.",
            "role_required": "Sales Engineer / Sales Manager",
            "credentials_required": "None — Standard internal CRM feature"
        },
        "fields": [
            ("Lead", "The customer enquiry associated with this task.", "Select customer from dropdown (Mandatory)"),
            ("Task Type", "Nature of the customer follow-up.", "Call, Meeting, Site Visit, Email, WhatsApp, Other"),
            ("Due Date & Time", "Deadline by which the action should be completed.", "e.g., 28/09/2026 at 02:30 PM"),
            ("Comments", "Background information and customer context.", "e.g., Inspect machine floor foundation bolts"),
            ("Next Action", "Concrete objective for this interaction.", "e.g., Finalize quotation commercial terms")
        ],
        "after_submission": "Clicking 'Done' marks the task completed, records the completion time, and updates your performance metrics.",
        "notifications": "Scheduled Background Sweep: Tasks approaching their deadline or becoming overdue are detected during periodic background sweeps, which update alert badges for you and your manager.",
        "rules": "All tasks marked 'Due Today' should be completed or rescheduled with a reason before you finish your work shift."
    },
    {
        "id": "3.8",
        "name": "Stage 5A Technical Data Collection (Plant & Specs)",
        "module": "Module 02: Enquiries / Module 04: Quotations",
        "purpose": "Collects comprehensive machinery engineering details from the customer's plant (pouch dimensions, film material, speed, floor layout, electrical power, and air pressure) before a quotation is prepared.",
        "who_can_access": "Sales Engineers, Sales Managers, State Heads, and Super Admin.",
        "where_to_click": "Inside 'Lead Actions' popup -> click the 'Technical Data' tab -> click 'Open Technical Data' (or open via the quotation drafting screen).",
        "steps": [
            "Open the customer's 'Lead Actions' popup window.",
            "Click on the 'Technical Data' tab, then click the 'Open Technical Data' button.",
            "In the 'Technical Data Collection' window, fill in the customer's technical requirements:",
            "  • Customer Requirement Form: Packaging style (center seal pouch, 3-side seal), film material (laminated, BOPP).",
            "  • Technical Input Data Sheet: Desired packaging speed (e.g., 45 pouches/min), filling weight range (e.g., 250g–1000g).",
            "  • Plant Layout: Ceiling height clearance, doorway dimensions, and floor space notes.",
            "  • Utility Requirements: Factory electrical power supply (415V, 3-Phase, 50Hz) and compressed air pressure (6 Bar).",
            "  • Product Sample Details: Note whether product samples (spices, grains, liquids) were received for machine sealing tests.",
            "  • Capacity Requirement & Budget Timeline: Target daily output and customer's purchase deadline.",
            "Upload customer layout drawings or sample photos using the 'Upload File' buttons.",
            "Click the blue 'Save Technical Data' button."
        ],
        "image": r"c:\Users\91944\tp_crm\super_admin_techdata_top.png",
        "caption": "Figure 3.8: Technical Data Collection Screen displaying pouch specifications, packaging speeds, and plant utility requirements.",
        "fields": [
            ("Packaging Material & Style", "Type of packaging film and pouch format.", "e.g., Center-seal pillow pouch, 70-micron laminated foil"),
            ("Pouch Dimensions", "Pouch width and length in millimeters.", "e.g., Width: 150mm, Length: 220mm"),
            ("Filling Weight & Accuracy", "Dosing grammage and allowable weight variance.", "e.g., 500g, +/- 1.0 gram"),
            ("Output Speed Required", "Target packaging production rate.", "e.g., 40 to 50 pouches per minute"),
            ("Factory Utilities Available", "Power voltage, compressed air supply, and water chilling.", "e.g., 415V AC, 3-Phase, 6 Bar air supply"),
            ("Sample Test Status", "Status of customer material samples sent to Technopac factory.", "e.g., Samples received; sealing trial passed")
        ],
        "after_submission": "The technical specifications are saved to the customer file and automatically appear as a reference summary box when creating a quotation.",
        "notifications": "Immediate Event-Triggered: Saving Stage 5A specifications immediately logs technical completion in the customer history timeline.",
        "rules": "For customized or high-speed machinery, collecting Stage 5A technical data is essential before drafting a quote to ensure the machine will fit the customer's factory."
    },
    {
        "id": "3.9",
        "name": "Drafting Commercial Quotations",
        "module": "Module 04: Quotations",
        "purpose": "Used by sales representatives to prepare official commercial proposals detailing packaging machinery models, commercial pricing in Rupees (₹), delivery lead times, and terms of sale.",
        "who_can_access": "Sales Engineers, Sales Managers, Branch Heads, State Heads, and Super Admin.",
        "where_to_click": "Click '04 Quotations' in the left-hand navigation sidebar -> click '+ New Quotation' in the top-right corner.",
        "steps": [
            "Open '04 Quotations' and click the amber '+ New Quotation' button.",
            "In the 'New Quotation' popup, select the customer Lead from the dropdown.",
            "If Stage 5A Technical Data was previously saved, review the customer requirements displayed in the reference box.",
            "Enter the machinery Item description (e.g., 'Automatic Form Fill & Seal Machine Model TP-420 with Nitrogen Flush').",
            "Enter the proposed commercial Amount in Rupees (₹) (e.g., 12,50,000).",
            "Select the transmission channel in 'Send Via': WhatsApp, Email, or WhatsApp & Email.",
            "Set the 'Valid Till' expiration date (defaults to 30 days from today).",
            "Click the blue 'Save Draft' button."
        ],
        "image": r"c:\Users\91944\tp_crm\super_admin_quotations.png",
        "caption": "Figure 3.9: Quotations Management Screen displaying quotation reference numbers, amounts, approval status badges, and action buttons.",
        "fields": [
            ("Lead Selection", "Customer enquiry this proposal is prepared for.", "Select customer from dropdown (Mandatory)"),
            ("Item Description", "Complete machine model name and included accessories.", "e.g., Auto Pouch Packing Machine TP-420 with Batch Coder"),
            ("Amount (₹)", "Commercial price offered for the equipment in Indian Rupees.", "e.g., ₹12,50,000 (Mandatory)"),
            ("Send Via", "Channel for transmitting the proposal to the buyer.", "WhatsApp, Email, or WhatsApp & Email"),
            ("Valid Till", "Date after which commercial pricing expires.", "Defaults to 30 calendar days")
        ],
        "after_submission": "Creates a quotation record (e.g., QT-0012) in 'Draft' status and updates the lead stage to 'Quoted'.",
        "notifications": "Immediate Event-Triggered: Saving a draft proposal is logged immediately to the customer communication history.",
        "rules": "Sales Engineers must submit proposals for management approval before sending them to customers if the amount exceeds their regional authority."
    },
    {
        "id": "3.10",
        "name": "Tiered Quotation Approval Workflow",
        "module": "Module 04: Quotations",
        "purpose": "Ensures commercial proposals, pricing discounts, and customized engineering specifications are reviewed and approved by management before being sent to customers.",
        "who_can_access": "State Heads, Branch Heads, Sales Managers, and Super Admin.",
        "where_to_click": "In '04 Quotations', locate the quotation in 'Pending Approval' status, or click 'Submit Approval' on a draft quote.",
        "steps": [
            "Sales Engineer: On your draft quotation, click the 'Submit Approval' button. The status changes to 'Pending Approval'.",
            "State Head / Manager: Log in and navigate to '04 Quotations'.",
            "Filter the list by Status: 'Pending Approval'.",
            "Click 'Review' on the quotation row to inspect the machine details, price offered, and customer technical requirements.",
            "To Approve: Click the green 'Approve' button. The quotation status changes to 'Approved' and unlocks the 'Send' button.",
            "To Reject: Click the red 'Reject' button. A prompt appears requiring a Rejection Reason (e.g., 'Discount too high; maximum allowable discount is 5%'). Enter the reason and confirm."
        ],
        "image": None,
        "placeholder": {
            "title": "Quotation Management Approval / Rejection Dialog",
            "page_nav": "04 Quotations -> Locate Pending Quote -> Click 'Review'",
            "exact_screen": "Quotation Review & Commercial Approval Modal",
            "what_to_capture": "Review popup showing machinery item details, proposed price (₹), discount percentage, customer requirements summary, and green 'Approve' / red 'Reject' buttons with rejection reason field.",
            "role_required": "State Head / Super Admin",
            "credentials_required": "None — Standard internal CRM management feature"
        },
        "fields": [
            ("Approval Status", "Current management governance status.", "Draft, Pending Approval, Approved, Rejected, Sent, Won"),
            ("Approving Manager", "Name of the State Head or Manager who reviewed the proposal.", "Recorded automatically"),
            ("Rejection Reason", "Mandatory explanation given when a proposal is rejected.", "e.g., Margin below regional threshold; revise accessories")
        ],
        "after_submission": "Approving unlocks the proposal so it can be dispatched. Rejecting returns the quotation to 'Draft' so the sales rep can make corrections.",
        "notifications": "Immediate Event-Triggered: Submitting a quote for approval immediately delivers a 'Quotation Approval Request' notification to the State Head / Super Admin. Approving or rejecting the proposal immediately notifies the Sales Engineer.",
        "rules": "Sales Engineers cannot send proposals marked 'Pending Approval' directly to customers until an authorized manager has clicked 'Approve'."
    },
    {
        "id": "3.11",
        "name": "Quotation Transmission (WhatsApp & Email)",
        "module": "Module 04: Quotations",
        "purpose": "Sends approved proposals directly to the customer's mobile phone via WhatsApp and to their email inbox, recording the dispatch in the customer's history.",
        "who_can_access": "Sales Engineers, Sales Managers, and Super Admin.",
        "where_to_click": "In '04 Quotations', locate the approved quotation -> click 'Send via WhatsApp' or 'Send via Email'.",
        "steps": [
            "Verify that the quotation status is 'Approved' (or 'Draft' if within your direct pricing authority).",
            "Click 'Send via WhatsApp' to send the quotation details and PDF document to the customer's WhatsApp.",
            "Alternatively, click 'Send via Email' to send an official proposal email to the customer's email address.",
            "Review the customer's phone number or email address in the confirmation prompt.",
            "Click 'Record Send' to confirm transmission.",
            "The quotation status changes to 'Sent', and a delivery entry is added to the customer's timeline."
        ],
        "image": None,
        "placeholder": {
            "title": "Quotation Documents & Delivery Transmission Window",
            "page_nav": "04 Quotations -> Locate Approved Quote -> Click 'Send / Resend'",
            "exact_screen": "Quotation Documents & Delivery Modal",
            "what_to_capture": "Delivery modal showing attached quotation document, channel selector (WhatsApp / Email), 'Record Send' button, and previous delivery history log.",
            "role_required": "Sales Engineer",
            "credentials_required": "Meta WhatsApp Business Cloud API credentials (for real WhatsApp delivery) or Corporate SMTP email credentials (for real email delivery). In standard demo mode, dispatches are logged to the CRM history."
        },
        "fields": [
            ("Destination Phone", "Customer mobile number for WhatsApp delivery.", "e.g., 9876543210 (Must include country code)"),
            ("Destination Email", "Customer email address for formal quotation proposal.", "e.g., purchase@evergreenspices.com"),
            ("Delivery Timestamp", "Exact date and time the proposal was dispatched.", "Recorded automatically")
        ],
        "after_submission": "Updates quotation status to 'Sent' and starts automated reminder countdowns (7 days and 3 days before expiry).",
        "notifications": "Immediate Event-Triggered: Recording the proposal dispatch immediately updates the customer delivery history. Scheduled Background Sweep: Pre-expiry reminders (7 days and 3 days before quote validity lapses) are evaluated by periodic background sweeps.",
        "rules": "Note on external messaging: Outgoing WhatsApp and Email delivery requires company API and SMTP server credentials configured by your IT administrator. Without configured credentials, transmissions are logged to the CRM timeline for internal tracking."
    },
    {
        "id": "3.12",
        "name": "Customer Quotation Response & Marking Deal Won",
        "module": "Module 04: Quotations",
        "purpose": "Records the customer's purchasing decision, enters the customer's official Purchase Order (PO) number, marks the quotation Won, and automatically generates an Order.",
        "who_can_access": "Sales Engineers, Sales Managers, Branch Heads, State Heads, and Super Admin.",
        "where_to_click": "In '04 Quotations', locate the sent quotation -> click 'Record Response' or 'Mark Won'.",
        "steps": [
            "Open '04 Quotations' and locate the quotation.",
            "Click the 'Record Response' button on the quotation row.",
            "Select the Customer Outcome: 'Accepted', 'Revision Requested', or 'Rejected'.",
            "If the customer requested changes: Select 'Revision Requested' and enter requested price or specification adjustments.",
            "If the customer accepted: Select 'Accepted' and enter the customer's official Purchase Order (PO) Number and PO Date.",
            "Click the amber 'Mark Won' button.",
            "The system converts the proposal into a confirmed Order (e.g., ORD-0005) and awards incentive points to the sales rep."
        ],
        "image": None,
        "placeholder": {
            "title": "Customer Quotation Response & PO Recording Modal",
            "page_nav": "04 Quotations -> Locate Sent Quote -> Click 'Record Response'",
            "exact_screen": "Customer Response & Purchase Order Entry Dialog",
            "what_to_capture": "Outcome selector showing Accepted / Revision Requested / Rejected options, Customer PO Number input field, PO Date picker, remarks textarea, and 'Mark Won' button.",
            "role_required": "Sales Engineer / Sales Manager",
            "credentials_required": "None — Standard internal CRM feature"
        },
        "fields": [
            ("Customer Outcome", "Formal commercial decision from the customer.", "Accepted, Revision Requested, Rejected"),
            ("Customer PO Number", "Official Purchase Order number issued by the buyer.", "e.g., PO-2026-8891 (Mandatory when Won)"),
            ("Order Remarks", "Commercial notes regarding delivery commitments or advance payment.", "e.g., 40% advance payment confirmed; delivery in 6 weeks")
        ],
        "after_submission": "Sets quotation status to 'Won', sets lead status to 'Won', creates an Order record in 'Order Received' stage, schedules customer feedback, and awards +20 Reward Points.",
        "notifications": "Immediate Event-Triggered: Marking a quotation Won immediately delivers an 'Order Received' notification to the Production Lead and Sales Management.",
        "rules": "Marking a deal Won permanently moves the customer into post-order manufacturing and fulfillment."
    },
    {
        "id": "3.13",
        "name": "Orders Overview & 5-Stage Lifecycle Progression",
        "module": "Module 05: Orders",
        "purpose": "The central operations board for tracking confirmed machinery orders through factory engineering, assembly, shipping, on-site commissioning, and warranty support.",
        "who_can_access": "Production, Accounts, Sales Managers, State Heads, Branch Heads, Service Engineers, and Super Admin.",
        "where_to_click": "Click '05 Orders' in the left-hand navigation sidebar.",
        "steps": [
            "Click '05 Orders' in the navigation menu.",
            "Review the master orders table displaying Order ID, Customer Name, Machine Model, Total Order Value (₹), Payment Status, and Current Stage.",
            "Inspect the visual 5-stage progress bar showing the sequential phases:",
            "  1. Order Received: Sales management confirms commercial terms and PO.",
            "  2. Production & Dispatch: Factory engineering review, fabrication, and carrier shipping.",
            "  3. Installation: Machine delivered to factory site; service engineer arrives and commissions.",
            "  4. After Sales Service: Handover complete; machine supported under warranty.",
            "  5. Installed: Final archived operational state.",
            "Click on any order row to open full Order Details."
        ],
        "image": r"c:\Users\91944\tp_crm\super_admin_orders.png",
        "caption": "Figure 3.13: Orders Management View displaying 5-stage milestone bar, order commercial values, and fulfillment status.",
        "fields": [
            ("Order ID", "Unique machinery order reference number.", "e.g., ORD-0005 (Generated automatically)"),
            ("Current Stage", "Sequential manufacturing and fulfillment milestone.", "Order Received -> Production & Dispatch -> Installation -> After Sales -> Installed"),
            ("Total Value (₹)", "Total contracted machinery purchase price.", "e.g., ₹14,50,000"),
            ("Payment Status", "Commercial payment collection state.", "Pending, Partial, Paid"),
            ("Technical Status", "Engineering readiness indicator.", "Spec Pending, Frozen, In Production, Dispatched")
        ],
        "after_submission": "The orders board updates in real time as teams complete manufacturing and installation milestones.",
        "notifications": "Immediate Event-Triggered: Sends alerts to relevant teams when an order advances to a new fulfillment stage.",
        "rules": "Orders must progress strictly forward through all 5 sequential stages. Stages cannot be skipped."
    },
    {
        "id": "3.14",
        "name": "Sales Management Order Confirmation",
        "module": "Module 05: Orders",
        "purpose": "Formal commercial approval by Sales Management, confirming that the customer Purchase Order matches the quotation and that advance payment terms have been agreed.",
        "who_can_access": "Sales Managers, State Heads, and Super Admin.",
        "where_to_click": "In '05 Orders', select an order showing status 'Order Received' -> click 'Confirm Order'.",
        "steps": [
            "Open '05 Orders' and select an order currently in 'Order Received' stage.",
            "Verify the customer Purchase Order copy, quoted machinery model, and advance payment details.",
            "Click the amber 'Confirm Order' button at the top of the order details view.",
            "In the confirmation dialog, enter confirmation notes or special delivery instructions for the factory.",
            "Click 'Authorize & Confirm'.",
            "The order status updates to 'Confirmed', unlocking the Stage 6A Technical Approval Queue for the engineering team."
        ],
        "image": None,
        "placeholder": {
            "title": "Sales Management Order Confirmation Dialog",
            "page_nav": "05 Orders -> Select Order in 'Order Received' -> Click 'Confirm Order'",
            "exact_screen": "Order Commercial Confirmation & Engineering Release Modal",
            "what_to_capture": "Confirmation window displaying customer PO number, advance payment verification checkbox, commercial remarks box, and 'Authorize & Confirm' button.",
            "role_required": "Sales Manager / State Head",
            "credentials_required": "None — Standard internal CRM management feature"
        },
        "fields": [
            ("Confirming Executive", "Name of the Sales Manager or State Head confirming the order.", "Recorded automatically"),
            ("Confirmation Date", "Exact timestamp of commercial authorization.", "Recorded automatically"),
            ("Factory Instructions", "Special packaging or delivery notes for the production team.", "e.g., Advance payment verified; standard 6-week delivery commitment")
        ],
        "after_submission": "Marks the order confirmed, unlocks the Stage 6A technical approval checklist, and alerts the Production Lead.",
        "notifications": "Immediate Event-Triggered: Confirming the order immediately delivers an 'Order Confirmed' notification to the Production Lead and Lead Owner.",
        "rules": "The factory floor cannot approve technical drawings or begin metal cutting until the order is officially confirmed by sales management."
    },
    {
        "id": "3.15",
        "name": "Stage 6A Technical Approval Checklist (7 Checkpoints)",
        "module": "Module 05: Orders / Module 05: Production",
        "purpose": "A quality control gate requiring engineering sign-off on 7 critical checkpoints before metal fabrication begins on the factory floor.",
        "who_can_access": "Production Lead, Engineering Team, and Super Admin.",
        "where_to_click": "In Order Details -> click 'Technical Approvals' tab (or navigate via '05 Production / Technical Approval' in sidebar).",
        "steps": [
            "Open the order from '05 Orders' or '05 Production / Technical Approval'.",
            "Review the 7 Stage 6A Technical Checkpoints:",
            "  1. Technical Questionnaire: Final packaging film, pouch shape, and bulk density sign-off.",
            "  2. Layout Approval: Factory floor space, clearance heights, and door entry drawings.",
            "  3. Drawing Approval: Mechanical CAD drawings and electrical PLC wiring schematics.",
            "  4. Machine Approval: Bill-of-materials and drive motor sizing verification.",
            "  5. Utility Confirmation: Power supply (415V/3Ph) and compressed air (6 Bar) confirmed.",
            "  6. Customer Sign-off: Formal customer sign-off on drawings and layout.",
            "  7. Engineering Freeze: Final lock freezing fabrication specifications.",
            "Click 'Review' next to each individual stage, review attached drawings, and click 'Approve' (or 'Mark Not Required' if inapplicable).",
            "Continue until all 7 checkpoints show green checkmarks."
        ],
        "image": r"c:\Users\91944\tp_crm\production_landing.png",
        "caption": "Figure 3.15: Production Technical Approval Workstation showing the 7 engineering checkpoints and status indicators.",
        "fields": [
            ("Technical Questionnaire", "Sign-off on packaging film specifications and pouch shape.", "Approved / Not Required"),
            ("Layout Approval", "Customer factory floor dimensions, height clearances, and bay placement.", "Approved / Not Required"),
            ("Drawing Approval", "Mechanical CAD blueprints and electrical PLC wiring diagrams.", "Approved / Not Required"),
            ("Machine Approval", "Component bill-of-materials and drive motor sizing verification.", "Approved / Not Required"),
            ("Utility Confirmation", "Power supply (415V/3Ph), compressed air (6 Bar), and chilling lines.", "Approved / Not Required"),
            ("Customer Sign-off", "Formal technical and drawing sign-off received from buyer.", "Approved / Not Required"),
            ("Engineering Freeze", "Final engineering lock freezing all machine dimensions.", "Approved / Not Required")
        ],
        "after_submission": "Records each engineering sign-off with the engineer's name and timestamp.",
        "notifications": "Immediate Event-Triggered: Approving an engineering checkpoint is immediately recorded in the order technical timeline.",
        "rules": "Every checkpoint must be explicitly approved or marked 'Not Required'. A partial checklist blocks the order from moving to fabrication."
    },
    {
        "id": "3.16",
        "name": "Engineering Freeze & Production Readiness",
        "module": "Module 05: Orders / Module 05: Production",
        "purpose": "Locks machinery engineering specifications, preventing further scope changes, and authorizes the factory floor to begin physical fabrication.",
        "who_can_access": "Production Lead and Super Admin.",
        "where_to_click": "Within the Stage 6A Checklist -> Item 7: 'Engineering Freeze'.",
        "steps": [
            "Verify that checkpoints 1 through 6 are fully approved.",
            "Click the 'Execute Engineering Freeze' button on checkpoint 7.",
            "A confirmation prompt appears warning that executing the freeze will lock all technical specifications.",
            "Enter Engineering Release Notes (e.g., 'Drawing rev 2.1 approved and released to shop floor for frame welding').",
            "Click 'Confirm Freeze'.",
            "A green banner appears: 'Production Ready — Final Engineering Freeze complete. Technical specifications are locked.'",
            "The order is now unlocked to advance to 'Production & Dispatch'."
        ],
        "image": None,
        "placeholder": {
            "title": "Engineering Freeze Confirmation & Release Modal",
            "page_nav": "05 Orders -> Technical Approvals -> Item 7: Engineering Freeze",
            "exact_screen": "Engineering Freeze Authorization Dialog",
            "what_to_capture": "Confirmation dialog with engineering release notes input, specification lock warning, and 'Confirm Freeze' button.",
            "role_required": "Production Lead",
            "credentials_required": "None — Standard internal CRM engineering feature"
        },
        "fields": [
            ("Frozen By", "Lead Production Engineer certifying the freeze.", "Recorded automatically"),
            ("Freeze Date", "Timestamp when engineering specifications were locked.", "Recorded automatically"),
            ("Release Notes", "Official authorization notes for the factory floor.", "e.g., Drawings released for frame assembly and wiring")
        ],
        "after_submission": "Unlocks the 'Advance to Production & Dispatch' button. Once frozen, specifications can only be reopened by a Super Admin.",
        "notifications": "Immediate Event-Triggered: Executing the Engineering Freeze immediately notifies the Sales Engineer and Production Supervisor.",
        "rules": "Once an order is frozen, making changes to machine dimensions requires management authorization."
    },
    {
        "id": "3.17",
        "name": "Production Fabrication & Assembly Workstation",
        "module": "Module 05: Production / Module 05: Orders",
        "purpose": "Used by factory engineers to track machinery fabrication milestones, electrical panel wiring, component assembly, and factory dry run testing.",
        "who_can_access": "Production Team, Sales Managers, State Heads, and Super Admin.",
        "where_to_click": "Click '05 Production / Technical Approval' in the left-hand navigation sidebar.",
        "steps": [
            "In Orders, advance the order stage to Stage 2: 'Production & Dispatch'.",
            "Open '05 Production / Technical Approval' from the sidebar.",
            "Open the active order from the production list.",
            "Update the manufacturing progress status: 'Fabrication', 'Wiring', 'Assembly', or 'Testing'.",
            "Record test run results (e.g., 'Continuous 50 bpm test run completed successfully with spice powder').",
            "Upload photos or test video links of the assembled machine.",
            "When manufacturing and quality inspections are complete, click 'Ready for Dispatch'."
        ],
        "image": None,
        "placeholder": {
            "title": "Shop Floor Production Progress & Testing Board",
            "page_nav": "Sidebar -> 05 Production / Technical Approval -> Select Active Order",
            "exact_screen": "Manufacturing Progress & Quality Testing Workstation",
            "what_to_capture": "Production milestone cards (Fabrication, Wiring, Assembly, Testing), speed achieved readout (bpm), test notes, and 'Ready for Dispatch' button.",
            "role_required": "Production Team",
            "credentials_required": "None — Standard internal CRM engineering feature"
        },
        "fields": [
            ("Production Status", "Active shop floor status.", "In Progress, Testing, Complete"),
            ("Test Speed Achieved", "Observed packaging speed during factory dry run.", "e.g., 52 pouches per minute"),
            ("Quality Inspector", "Quality engineer who signed off on factory testing.", "Quality Inspector Name")
        ],
        "after_submission": "Flags the machine as ready for shipping and prompts the Accounts team to confirm pre-dispatch payment collection.",
        "notifications": "Immediate Event-Triggered: Flagging an order as 'Ready for Dispatch' immediately alerts the Accounts team and Lead Owner.",
        "rules": "Pre-dispatch payments should be verified with Accounts before booking transport logistics."
    },
    {
        "id": "3.18",
        "name": "Machinery Crating & Logistics Carrier Dispatch",
        "module": "Module 05: Orders / Module 05: Production",
        "purpose": "Documents machinery crating, transport logistics carrier booking, truck numbers, and waybill consignment references when shipping equipment to a customer factory.",
        "who_can_access": "Production Lead, Accounts, and Super Admin.",
        "where_to_click": "In Order Details -> click 'Record Dispatch' button.",
        "steps": [
            "Confirm that machinery crating is complete and that machine serial number plates are attached.",
            "Click the 'Record Dispatch' button on the order view.",
            "Enter the Logistics Carrier Name (e.g., 'VRL Logistics Express', 'TCI Freight').",
            "Enter the Waybill / Consignment / LR Number (e.g., 'VRL-BLR-9042').",
            "Enter the Transport Truck Registration Number (e.g., 'KA-04-E-4921').",
            "Select the Dispatch Date and estimated delivery date.",
            "Enter Crating Notes (e.g., '2 wooden crates: main packaging unit and infeed bucket conveyor').",
            "Click 'Save Dispatch Details'.",
            "Click 'Advance to Installation' to move the order to Stage 3."
        ],
        "image": None,
        "placeholder": {
            "title": "Logistics Carrier Dispatch & Waybill Entry Modal",
            "page_nav": "05 Orders -> Select Order -> Click 'Record Dispatch'",
            "exact_screen": "Logistics Carrier Dispatch Entry Dialog",
            "what_to_capture": "Dispatch popup with Carrier Name input, Waybill / LR Number field, Vehicle Registration Number, Dispatch Date picker, Crating Notes textarea, and 'Save Dispatch Details' button.",
            "role_required": "Production / Accounts",
            "credentials_required": "None — Standard internal CRM operations feature"
        },
        "fields": [
            ("Carrier Name", "Logistics or freight transport company.", "e.g., VRL Logistics Express (Mandatory)"),
            ("Waybill / LR Number", "Consignment tracking docket reference.", "e.g., VRL-BLR-9042 (Mandatory)"),
            ("Vehicle Number", "Transport truck registration number.", "e.g., KA-04-E-4921"),
            ("Dispatch Date", "Date the machinery departed the factory premises.", "Select date"),
            ("Crating Notes", "Description of wooden crates and packed components.", "e.g., 2 wooden crates with weatherproof plastic wrap")
        ],
        "after_submission": "Marks the order dispatched, advances the stage to 'Installation', and notifies the assigned sales representative and accounts team.",
        "notifications": "Immediate Event-Triggered: Saving carrier dispatch details immediately delivers an 'Order Dispatched' notification to the Lead Owner and Accounts team.",
        "rules": "Entering a valid Waybill / LR number is mandatory to enable consignment tracking."
    },
    {
        "id": "3.19",
        "name": "On-site Machine Installation & Commissioning",
        "module": "Module 05: Orders / Module 02: My Service Portal",
        "purpose": "Coordinates field service engineer travel, arrival at customer plant, machinery uncrating, mechanical erection, electrical wiring, calibration, and live production runs.",
        "who_can_access": "Service Engineers, Support Team, State Heads, and Super Admin.",
        "where_to_click": "In '05 Orders' (Stage 3: Installation), click 'Assign Engineer' or 'Schedule Installation'.",
        "steps": [
            "Support or State Head: In the Installation stage, select a certified Service Engineer from the dropdown.",
            "Set the planned Installation Date and click 'Schedule Installation'.",
            "Service Engineer: Open '02 My Service Portal' on your phone or laptop to view the installation assignment.",
            "Contact the customer's plant manager to confirm arrival time and site readiness.",
            "On the scheduled date, arrive at the customer factory and uncrate the machinery.",
            "Inspect civil foundation bolts, connect electrical wiring, connect compressed air lines, and level the machine.",
            "Perform live testing and calibration using customer packaging materials and product."
        ],
        "image": None,
        "placeholder": {
            "title": "Installation Scheduling & Service Engineer Assignment View",
            "page_nav": "05 Orders -> Stage 3 (Installation) -> Assign / Schedule",
            "exact_screen": "Installation Assignment & Scheduling Panel",
            "what_to_capture": "Engineer selection dropdown, scheduled appointment date picker, customer site address, and 'Schedule Installation' action button.",
            "role_required": "Support / State Head",
            "credentials_required": "None — Standard internal CRM scheduling feature"
        },
        "fields": [
            ("Assigned Engineer", "Field technician responsible for on-site commissioning.", "Select engineer from dropdown (Mandatory)"),
            ("Installation Date", "Agreed date for on-site commissioning.", "Select date"),
            ("Installation Status", "Current commissioning status.", "Scheduled, In Progress, Completed")
        ],
        "after_submission": "Assigns the engineer and adds the appointment to the engineer's service portal schedule.",
        "notifications": "Immediate Event-Triggered: Assigning an installation engineer immediately sends an 'Installation Assigned' notification to that technician.",
        "rules": "Engineers must verify electrical grounding and compressed air pressure before turning on the machine main power switch."
    },
    {
        "id": "3.20",
        "name": "Mobile Field GPS Arrival Check-in",
        "module": "Module 05: Orders / Module 19: Service Complaints / Module 02: My Service Portal",
        "purpose": "Verifies that a field service engineer has physically arrived at the customer factory site by capturing a one-time GPS location snapshot upon clicking 'Start Visit'.",
        "who_can_access": "Service Engineers (using their mobile phone browser or laptop).",
        "where_to_click": "In '02 My Service Portal' or inside the customer ticket -> click the green 'Start Visit' button.",
        "steps": [
            "When you arrive at the customer factory gate, open the CRM on your mobile phone browser.",
            "Open '02 My Service Portal' from the navigation menu.",
            "Find the assigned Installation or Service Complaint ticket.",
            "Click the green 'Start Visit' button.",
            "When the browser asks: 'Allow technopac crm to access your location?', tap 'Allow'.",
            "The system records a single point-in-time GPS coordinate snapshot (latitude and longitude) and stamps your arrival time.",
            "The ticket status changes to 'In Progress', confirming you are on site."
        ],
        "image": None,
        "placeholder": {
            "title": "Mobile Browser GPS Arrival Check-in Prompt",
            "page_nav": "02 My Service Portal -> Select Ticket -> Click 'Start Visit'",
            "exact_screen": "Mobile GPS Arrival Snapshot Dialog",
            "what_to_capture": "Mobile browser location permission popup, captured GPS coordinate readout (Latitude / Longitude), arrival timestamp, and green 'Visit Started' confirmation badge.",
            "role_required": "Service Engineer",
            "credentials_required": "Device Location Permissions: Service Engineer must tap 'Allow' when the mobile phone browser requests GPS access. (No third-party paid service required)."
        },
        "fields": [
            ("GPS Coordinates", "Single point-in-time latitude and longitude captured at arrival.", "e.g., 12.9716° N, 77.5946° E (Auto-captured)"),
            ("Arrival Timestamp", "Exact date and time the technician started on-site work.", "Recorded automatically"),
            ("Location Accuracy", "GPS accuracy radius in meters.", "e.g., Accurate within 15 meters")
        ],
        "after_submission": "Saves your arrival time and GPS coordinates in the service record and marks the visit as active.",
        "notifications": "Immediate Event-Triggered: Tapping 'Start Visit' immediately records the verified arrival time and GPS coordinates in the service record.",
        "rules": "Clarification on GPS function: The CRM captures a single location snapshot when you click 'Start Visit'. It does not track continuous background movement or trace vehicle routes."
    },
    {
        "id": "3.21",
        "name": "Customer Commissioning Sign-Off & Handover",
        "module": "Module 05: Orders",
        "purpose": "Formal completion of machinery commissioning, recording customer plant manager approval, uploading completion photos, and handing over the machine to the buyer.",
        "who_can_access": "Service Engineers, State Heads, and Super Admin.",
        "where_to_click": "In the Order Installation screen -> click 'Customer Sign-off' followed by 'Complete Installation'.",
        "steps": [
            "Run a successful 1-hour continuous packaging trial in the presence of the customer plant manager.",
            "Click the 'Customer Sign-Off' button in the installation view.",
            "Enter the Sign-Off Contact Person Name and Designation (e.g., 'S. Ramanathan, VP Operations').",
            "Upload a photo of the signed commissioning certificate and a photo of the running machine.",
            "Enter handover remarks (e.g., 'Machine running at 50 bpm; factory operators trained on HMI touch screen controls').",
            "Click 'Complete Installation'.",
            "The order automatically transitions to Stage 4: 'After Sales Service' (or 'Installed')."
        ],
        "image": None,
        "placeholder": {
            "title": "Customer Commissioning Sign-Off & Photo Upload Modal",
            "page_nav": "05 Orders -> Installation Stage -> Click 'Customer Sign-off'",
            "exact_screen": "Commissioning Handover & Customer Acceptance Modal",
            "what_to_capture": "Sign-off popup showing Customer Contact Name, Designation, Handover Remarks textarea, photo upload button, and blue 'Complete Installation' button.",
            "role_required": "Service Engineer",
            "credentials_required": "None — Standard internal CRM engineering feature"
        },
        "fields": [
            ("Sign-Off Person", "Name of the customer's factory manager signing off on the machine.", "e.g., S. Ramanathan (Mandatory)"),
            ("Designation", "Job title of the customer signatory.", "e.g., VP Operations / Plant Head"),
            ("Handover Remarks", "Summary of trial results and operator training provided.", "e.g., 50 bpm achieved; operators trained on sealing adjustments")
        ],
        "after_submission": "Advances order stage to 'After Sales Service', schedules a customer satisfaction feedback survey, and awards +10 Reward Points to the engineer.",
        "notifications": "Immediate Event-Triggered: Completing installation immediately delivers an 'Installation Completed' notification to the State Head, Accounts team, and Sales Representative.",
        "rules": "Uploading a handover photo and entering the customer plant manager's name are required before installation can be closed."
    },
    {
        "id": "3.22",
        "name": "Service Complaint Ticket Logging & Triage",
        "module": "Module 19: Service Complaints",
        "purpose": "Used by support staff and service engineers to register machine breakdown calls, record fault descriptions, set urgency levels, and dispatch technicians.",
        "who_can_access": "Support Team, Service Engineers, Sales Managers, and Super Admin.",
        "where_to_click": "Click '19 Service Complaints' in the sidebar -> click '+ New Service Complaint' in the top-right corner.",
        "steps": [
            "Open '19 Service Complaints' and click '+ New Service Complaint'.",
            "Enter the Customer Name and primary Phone Number.",
            "Select the Machine / Product that requires maintenance.",
            "Select the customer's Operating State and City to identify local service coverage.",
            "Select Priority Level:",
            "  • 'Normal': Routine inquiry (24-hour response target).",
            "  • 'High': Machine running with errors (8-hour response target).",
            "  • 'Urgent': Complete machine breakdown / plant stoppage (4-hour response target).",
            "In 'Complaint / Reported Issue', describe the problem in the customer's own words (e.g., 'Vertical sealing jaws not heating properly').",
            "Click 'Log Complaint'."
        ],
        "image": None,
        "placeholder": {
            "title": "Service Breakdown Complaint Logging & Triage Window",
            "page_nav": "Sidebar -> 19 Service Complaints -> Click '+ New Service Complaint'",
            "exact_screen": "New Service Complaint Registration Dialog",
            "what_to_capture": "Ticket entry form displaying Customer Name, Phone, Machine model selector, Priority dropdown (Normal/High/Urgent), Reported Issue textarea, and 'Log Complaint' button.",
            "role_required": "Support / Service Engineer",
            "credentials_required": "None — Standard internal CRM support feature"
        },
        "fields": [
            ("Ticket Number", "Unique service complaint reference number.", "e.g., SC-0018 (Generated automatically)"),
            ("Priority", "Urgency level setting the response target.", "Normal (24h), High (8h), Urgent (4h)"),
            ("Reported Issue", "Description of observed machine breakdown.", "e.g., Sealing jaw temperature dropping; machine stopping"),
            ("Location", "Customer factory state and city.", "e.g., Telangana / Hyderabad")
        ],
        "after_submission": "Creates ticket SC-0018, automatically routes the complaint to the nearest available service engineer, and starts the response countdown clock.",
        "notifications": "Immediate Event-Triggered: Logging a complaint immediately delivers a 'Service Complaint Assigned' notification to the assigned technician. Scheduled Background Sweep: If the ticket approaches or breaches its SLA target without technician arrival, periodic background sweeps evaluate the timer and dispatch escalation notices.",
        "rules": "Urgent tickets breaching their response target trigger automated escalation alerts to the State Head and Support Lead."
    },
    {
        "id": "3.23",
        "name": "Service Ticket Diagnosis & Machine Photos",
        "module": "Module 19: Service Complaints / Module 02: My Service Portal",
        "purpose": "Used by field service engineers to document root-cause diagnosis, record parts repaired or replaced, attach photos of the serviced machine, and close tickets.",
        "who_can_access": "Service Engineers, Support Team, and Super Admin.",
        "where_to_click": "Open ticket in '02 My Service Portal' -> click 'Service Work' -> click 'Resolve & Close Ticket'.",
        "steps": [
            "Service Engineer: Open the assigned ticket in '02 My Service Portal'.",
            "In the 'Service Ticket' window, select the Machine Condition ('Optimal', 'Fair / Running', 'Needs Attention', 'Critical').",
            "Enter the Problem Cause: Explain the underlying technical root cause (e.g., 'Loose thermocouple wiring connection caused temperature reading error').",
            "Enter Action Taken: Describe what you repaired or replaced (e.g., 'Re-terminated sensor wiring, replaced heating cartridge, recalibrated temperature controller').",
            "Enter Diagnosis / Work Done with any additional technical observations.",
            "Click the 'Photo' file input to attach a photo of the repaired machine assembly.",
            "Click the blue 'Resolve & Close Ticket' button.",
            "The ticket is marked Resolved and the customer is prompted for feedback."
        ],
        "image": r"c:\Users\91944\tp_crm\service_engineer_portal.png",
        "caption": "Figure 3.23: My Service Portal showing assigned breakdown tickets, preventative maintenance visits, and resolution controls.",
        "fields": [
            ("Machine Condition", "Overall operating health of the packaging equipment.", "Optimal, Fair / Running, Needs Attention, Critical"),
            ("Problem Cause", "Root technical cause identified by technician.", "e.g., Loose thermocouple sensor wire (Mandatory)"),
            ("Action Taken", "Engineering repairs and adjustments made on site.", "e.g., Replaced thermocouple probe and recalibrated HMI (Mandatory)"),
            ("Serviced Photo", "Photograph showing repaired components or running machine.", "Attach image file (.jpg, .png)")
        ],
        "after_submission": "Marks ticket Resolved, logs the service in the machine's maintenance history, and awards +10 Reward Points.",
        "notifications": "Immediate Event-Triggered: Resolving the service ticket immediately delivers a resolution notification to the Support Team and Sales Representative.",
        "rules": "Entering both Problem Cause and Action Taken is mandatory to build a complete machine servicing history."
    },
    {
        "id": "3.24",
        "name": "Emergency Spare Parts Field Requisition",
        "module": "Module 12: Spare Parts / Module 19: Service Complaints",
        "purpose": "Allows service engineers on site at a customer factory to request urgent replacement parts (heating elements, sealing belts, blades) from the central warehouse.",
        "who_can_access": "Service Engineers and Support Team.",
        "where_to_click": "Inside a Service Complaint ticket -> click 'Request Spare Part' (or open '12 Spare Parts' -> click '+ Request Part').",
        "steps": [
            "Inside the active service ticket or from '12 Spare Parts', click the '+ Request Part' button.",
            "In the 'Request Spare Part' popup, select the required Part from the catalog (e.g., 'Heating Cartridge 230V 500W', 'Teflon Sealing Belt').",
            "Enter the Quantity needed (e.g., 2).",
            "Select the linked Service Visit or Complaint number.",
            "In 'Notes', explain why the part needs replacement (e.g., 'Customer heating element burnt out; urgent overnight courier requested').",
            "Click 'Submit Request'.",
            "The request appears in the warehouse queue with status 'Pending'."
        ],
        "image": None,
        "placeholder": {
            "title": "Emergency Spare Parts Requisition Dialog",
            "page_nav": "19 Service Complaints -> Service Ticket -> Click 'Request Spare Part'",
            "exact_screen": "Spare Part Requisition Modal",
            "what_to_capture": "Requisition popup with Spare Part SKU dropdown, Quantity input, linked Service Visit selector, urgency notes textarea, and 'Submit Request' button.",
            "role_required": "Service Engineer",
            "credentials_required": "None — Standard internal CRM inventory feature"
        },
        "fields": [
            ("Part SKU / Name", "Component from the central catalog.", "Select part from dropdown (Mandatory)"),
            ("Quantity", "Number of replacement units required.", "e.g., 2 units (Mandatory)"),
            ("Service Ticket Link", "Associated breakdown ticket number.", "e.g., SC-0018"),
            ("Notes", "Reason for part failure and urgency instructions.", "e.g., Element worn; customer packaging line stopped")
        ],
        "after_submission": "Creates a pending spare part requisition and notifies the Warehouse / Production manager.",
        "notifications": "Immediate Event-Triggered: Submitting a spare part request immediately alerts the Production / Warehouse team.",
        "rules": "Every spare part request must be linked to an active service complaint or AMC visit for inventory accountability."
    },
    {
        "id": "3.25",
        "name": "Warehouse Spare Parts Stock & Dispatch",
        "module": "Module 12: Spare Parts",
        "purpose": "Used by warehouse and production managers to manage inventory levels of spare parts, monitor low-stock warnings, and dispatch parts to technicians in the field.",
        "who_can_access": "Production Team, Warehouse Managers, and Super Admin.",
        "where_to_click": "Click '12 Spare Parts' in the left-hand navigation sidebar.",
        "steps": [
            "Open '12 Spare Parts' from the sidebar.",
            "Review the catalog table: Part Name, SKU, Unit, Available Stock, Reorder Level, and Unit Price (₹).",
            "To add a new catalog part: Click '+ Add Part', enter Name, SKU, Unit, Opening Stock, and Reorder Level, then click 'Add Part'.",
            "To fulfill a technician's field request: Locate the pending request in the 'Pending Requests' list.",
            "Enter courier dispatch tracking details (courier name, consignment tracking number).",
            "Click 'Confirm Dispatch'.",
            "The warehouse stock count is automatically reduced by the dispatched quantity."
        ],
        "image": None,
        "placeholder": {
            "title": "Warehouse Spare Parts Inventory Ledger & Dispatch Queue",
            "page_nav": "Sidebar -> 12 Spare Parts",
            "exact_screen": "Spare Parts Catalog & Requisition Fulfillment Screen",
            "what_to_capture": "Inventory table showing Part Name, SKU code, Unit (pcs), Available Stock, Reorder Level warnings, pending field requests list, and 'Dispatch' action button.",
            "role_required": "Production / Warehouse Manager",
            "credentials_required": "None — Standard internal CRM inventory feature"
        },
        "fields": [
            ("Part Name & SKU", "Component name and unique inventory code.", "e.g., Teflon Sealing Tape (SKU: SP-TEF-001)"),
            ("Available Stock", "Current quantity in the central factory warehouse.", "e.g., 45 pcs"),
            ("Reorder Level", "Minimum stock threshold triggering replenishment notice.", "e.g., 10 pcs"),
            ("Tracking Number", "Courier tracking number for dispatched parts.", "e.g., DTDC-BLR-88492")
        ],
        "after_submission": "Reduces warehouse stock count, marks requisition 'Dispatched', and records the dispatch in inventory history.",
        "notifications": "Immediate Event-Triggered: Fulfilling a spare part request immediately sends courier tracking details to the requesting Service Engineer.",
        "rules": "Stock cannot be reduced below zero. The system will prevent dispatch if requested quantity exceeds available stock."
    },
    {
        "id": "3.26",
        "name": "Annual Maintenance Contracts (AMC) Creation",
        "module": "Module 06: AMC System",
        "purpose": "Creates post-warranty service agreements and automatically generates a full year's schedule of 4 quarterly preventative maintenance (PM) service visits.",
        "who_can_access": "Support Team, Sales Managers, State Heads, and Super Admin.",
        "where_to_click": "Click '06 AMC System' in the left-hand navigation sidebar -> click '+ Create AMC' button.",
        "steps": [
            "Open '06 AMC System' and click '+ Create AMC'.",
            "In the popup, select the fulfilled customer Order from the dropdown.",
            "Select the Contract Start Date.",
            "Verify Duration in months (defaults to 12 months).",
            "Verify Visits Per Year (defaults to 4 visits for quarterly preventative maintenance).",
            "Enter Contract Value in Rupees (₹) (e.g., 75,000).",
            "Click the blue 'Create AMC' button.",
            "The system creates contract AMC-0004 and automatically places 4 quarterly maintenance visits onto the '07 Service Reminders' schedule."
        ],
        "image": None,
        "placeholder": {
            "title": "AMC Contract Creation & Auto-Scheduled Visits Form",
            "page_nav": "Sidebar -> 06 AMC System -> Click '+ Create AMC'",
            "exact_screen": "New AMC Contract Registration Modal",
            "what_to_capture": "Contract modal with Order dropdown, Start Date picker, Duration (12 months), Visits/Year (4), Contract Value input, and blue 'Create AMC' button.",
            "role_required": "Support / State Head",
            "credentials_required": "None — Standard internal CRM contract feature"
        },
        "fields": [
            ("Contract Reference", "Unique maintenance agreement identifier.", "e.g., AMC-0004 (Generated automatically)"),
            ("Order Reference", "The customer machinery order covered by this agreement.", "Select order from dropdown (Mandatory)"),
            ("Duration", "Agreement validity length.", "Default: 12 months"),
            ("Visits / Year", "Number of routine preventative service inspections.", "Default: 4 visits (Quarterly: Q1, Q2, Q3, Q4)"),
            ("Contract Value (₹)", "Annual commercial maintenance fee.", "e.g., ₹75,000")
        ],
        "after_submission": "Creates contract record and automatically generates 4 dated visits in '07 Service Reminders' spread evenly across the year.",
        "notifications": "Immediate Event-Triggered: Creating an AMC agreement immediately notifies the State Head and Lead Owner, and generates 4 quarterly visit records. Scheduled Background Sweep: Contract renewal reminders at 30 days and 15 days before expiration are evaluated during periodic background sweeps.",
        "rules": "Customer machinery must be fully installed and commissioned before an AMC agreement can be created."
    },
    {
        "id": "3.27",
        "name": "Preventative Maintenance (PM) Visit Rescheduling",
        "module": "Module 07: Service Reminders",
        "purpose": "Tracks upcoming quarterly maintenance visits and allows service staff to reschedule dates when a customer factory requests a postponement, recording the reason.",
        "who_can_access": "Service Engineers, Support Team, State Heads, and Super Admin.",
        "where_to_click": "Click '07 Service Reminders' in the left-hand navigation sidebar.",
        "steps": [
            "Open '07 Service Reminders'.",
            "Review the calendar table: Visit ID, Customer Name, Machine Model, Scheduled Date, Assigned Technician, and Status.",
            "If a customer requests a date change: Click the 'Reschedule' button on that visit row.",
            "In the 'Reschedule Visit' popup, select the New Date.",
            "Enter the Reschedule Reason (e.g., 'Customer factory closed for annual machinery maintenance shutdown; requested 1-week postponement').",
            "Click 'Confirm New Date'.",
            "The appointment date is updated and the reason is recorded in the visit history."
        ],
        "image": None,
        "placeholder": {
            "title": "Service Reminders Schedule & Reschedule Modal",
            "page_nav": "Sidebar -> 07 Service Reminders -> Click 'Reschedule'",
            "exact_screen": "Preventative Maintenance Visit Reschedule Dialog",
            "what_to_capture": "Visit table with upcoming dates and reschedule popup displaying New Date picker, reason notes field, and 'Confirm New Date' button.",
            "role_required": "Service Engineer / Support",
            "credentials_required": "None — Standard internal CRM scheduling feature"
        },
        "fields": [
            ("Visit ID", "Unique preventative maintenance visit identifier.", "e.g., SV-0024"),
            ("Original Scheduled Date", "Previously planned date for maintenance.", "e.g., 15/10/2026"),
            ("New Scheduled Date", "Postponed appointment date.", "e.g., 22/10/2026 (Mandatory)"),
            ("Reschedule Reason", "Customer or operational explanation for the delay.", "e.g., Plant holiday shutdown (Mandatory)")
        ],
        "after_submission": "Updates the appointment date and logs the change in the visit history trail.",
        "notifications": "Immediate Event-Triggered: Rescheduling an appointment logs the new date and reason immediately. Scheduled Background Sweep: Overdue preventative maintenance visits are detected by periodic background sweeps, which alert the State Head.",
        "rules": "Providing a clear reason is mandatory whenever an appointment date is changed."
    },
    {
        "id": "3.28",
        "name": "AMC Contract Renewal Negotiations",
        "module": "Module 06: AMC System",
        "purpose": "Manages contract renewal discussions when agreements approach their 12-month expiration, alerting staff at 30 days and 15 days to secure renewed contracts.",
        "who_can_access": "Support Team, Sales Managers, State Heads, and Super Admin.",
        "where_to_click": "In '06 AMC System', locate an expiring contract -> click 'Renewal Call'.",
        "steps": [
            "Contracts entering their final 30 days trigger renewal reminder alarms.",
            "In '06 AMC System', filter contracts by 'Expiring Soon'.",
            "Click the 'Renewal Call' button on the contract row.",
            "In the 'Renewal Call' popup, select the Call Outcome ('Renewed', 'Follow Up Required', 'Declined').",
            "If follow-up is needed: Set a callback date and time on the clock dial.",
            "Enter notes in 'Sales Person Remarks' detailing customer renewal negotiations.",
            "Click 'Save Call Outcome'.",
            "If the customer accepted: Click 'Create AMC' to establish the renewed 12-month contract."
        ],
        "image": None,
        "placeholder": {
            "title": "AMC Contract Renewal Logging & Negotiation Form",
            "page_nav": "06 AMC System -> Locate Expiring Contract -> Click 'Renewal Call'",
            "exact_screen": "AMC Renewal Call & Negotiation Dialog",
            "what_to_capture": "Renewal popup displaying customer name, contract expiration date, call outcome dropdown, clock callback selector, notes textarea, and 'Save Call Outcome' button.",
            "role_required": "Support / State Head",
            "credentials_required": "None — Standard internal CRM contract feature"
        },
        "fields": [
            ("Expiration Date", "Contract end date.", "e.g., 30/09/2026"),
            ("Days Remaining", "Days left before agreement lapses.", "e.g., 18 days remaining"),
            ("Renewal Outcome", "Customer intention regarding contract extension.", "Renewed, Follow Up Required, Declined"),
            ("Renewal Value (₹)", "Commercial price offered for the renewed 12-month period.", "e.g., ₹80,000")
        ],
        "after_submission": "Logs the renewal conversation in the contract history and updates renewal tracking reports.",
        "notifications": "Scheduled Background Sweep: Renewal notices at 30 days and 15 days before expiration are evaluated and delivered during periodic background sweeps.",
        "rules": "Expired agreements that are not renewed within 15 days after expiration are marked as 'Expired'."
    },
    {
        "id": "3.29",
        "name": "Customer CSAT Feedback Capture",
        "module": "Module 08: Feedback",
        "purpose": "Collects customer satisfaction ratings (1 to 5 stars) and testimonials after machinery installation or service repairs, rewarding staff with incentive points.",
        "who_can_access": "Support Team, Sales Managers, State Heads, and Super Admin.",
        "where_to_click": "Click '08 Feedback' in the left-hand navigation sidebar.",
        "steps": [
            "Customer feedback requests are automatically scheduled when an order is won, a machine is commissioned, or a service complaint is resolved.",
            "Open '08 Feedback' and filter by 'Pending'.",
            "Click 'Record Feedback' on the customer's row.",
            "In the 'Record Customer Feedback' popup, select the customer's Star Rating (5 — Excellent, 4 — Good, 3 — Average, 2 — Poor, 1 — Very Poor).",
            "In the 'Comment' box, enter the customer's comments or testimonials.",
            "Click the blue 'Save Feedback' button.",
            "Ratings of 4 or 5 stars automatically award +15 Reward Points to the responsible employee."
        ],
        "image": None,
        "placeholder": {
            "title": "Customer Star Rating & Feedback Entry Modal",
            "page_nav": "Sidebar -> 08 Feedback -> Click 'Record Feedback'",
            "exact_screen": "Customer CSAT Feedback Rating Dialog",
            "what_to_capture": "Feedback popup with 1 to 5 Star rating dropdown, customer comments textarea, and blue 'Save Feedback' button.",
            "role_required": "Support / Sales Manager",
            "credentials_required": "None — Standard internal CRM customer voice feature"
        },
        "fields": [
            ("Event Type", "Originating business milestone.", "Order Won, Machine Commissioned, Service Complaint"),
            ("Star Rating", "Customer satisfaction score.", "1 Star (Very Poor) to 5 Stars (Excellent)"),
            ("Customer Comment", "Customer feedback comments.", "e.g., Technician arrived promptly and machine is running smoothly")
        ],
        "after_submission": "Saves the rating and awards +15 Reward Points to the responsible employee if rated 4 or 5 stars.",
        "notifications": "Immediate Event-Triggered: Submitting customer feedback immediately updates the employee's reward points balance. Ratings of 1 or 2 stars immediately trigger an alert to the State Head.",
        "rules": "Feedback should be collected directly from the customer plant manager or purchasing head."
    },
    {
        "id": "3.30",
        "name": "Staff Rewards Points & Performance Leaderboard",
        "module": "Module 11: Rewards",
        "purpose": "A recognition and incentive board that automatically awards points for winning deals, resolving service complaints, and receiving positive customer reviews.",
        "who_can_access": "All 10 Role Tiers (All staff members).",
        "where_to_click": "Click '11 Rewards' in the left-hand navigation sidebar.",
        "steps": [
            "Open '11 Rewards' from the sidebar.",
            "Review your Personal Reward Balance Card at the top (Total Points Earned, Current Rank).",
            "Review the Points History table showing recent earnings (+20 Points for Deal Won, +10 Points for Service Completed, +15 Points for 5-Star Feedback).",
            "Review the company-wide Employee Leaderboard ranking top performers across sales and service.",
            "Super Admins and Managers can award spot bonus points by clicking '+ Award Points'."
        ],
        "image": None,
        "placeholder": {
            "title": "Staff Rewards Points Card & Company Leaderboard",
            "page_nav": "Sidebar -> 11 Rewards",
            "exact_screen": "Employee Rewards Points & Company Leaderboard Screen",
            "what_to_capture": "Personal point card, points earnings history table with reasons (+20 Won, +10 Service, +15 CSAT), company leaderboard rankings, and '+ Award Points' button.",
            "role_required": "All Roles",
            "credentials_required": "None — Standard internal CRM gamification feature"
        },
        "fields": [
            ("Point Balance", "Cumulative reward points earned by the employee.", "e.g., 145 points"),
            ("Company Rank", "Position on the company-wide leaderboard.", "e.g., #1, #2, #3"),
            ("Point Values", "Points awarded per business accomplishment.", "Lead Won: +20 | Service Fixed: +10 | 5-Star CSAT: +15")
        ],
        "after_submission": "Spot points immediately update the employee's point balance and leaderboard ranking.",
        "notifications": "Immediate Event-Triggered: Awarding spot points or earning points immediately delivers an in-app reward notification to the employee.",
        "rules": "Reward points reset at the end of each annual performance cycle."
    },
    {
        "id": "3.31",
        "name": "Staff Attendance & Branch Geofence Verification",
        "module": "Module 13: Attendance",
        "purpose": "Tracks daily employee work hours, check-ins, lunch breaks, and check-outs while verifying location against your branch office boundary.",
        "who_can_access": "All Staff Members (for personal attendance); Branch Heads and Super Admin (for reviewing team attendance).",
        "where_to_click": "Use the Presence Status dropdown in the sidebar, or click '13 Attendance' in the sidebar navigation.",
        "steps": [
            "At the start of your work shift (09:00 AM), open the CRM on your browser.",
            "In the left sidebar, click the Presence Status dropdown and change 'Offline' to 'Active'.",
            "The browser will ask for location permission; tap 'Allow'.",
            "The system checks your location against your branch office boundary (within 5 km radius) and records your check-in time.",
            "When taking lunch or tea breaks, select 'On Break' from the sidebar.",
            "Upon returning from break, switch back to 'Active'.",
            "At the end of your shift (06:00 PM), select 'Offline' (Check Out).",
            "Open '13 Attendance' to review your monthly attendance record and hours worked."
        ],
        "image": None,
        "placeholder": {
            "title": "Daily Attendance Check-In & Monthly Timesheet View",
            "page_nav": "Sidebar -> 13 Attendance",
            "exact_screen": "Employee Attendance Timesheet & Geofence Log Screen",
            "what_to_capture": "Presence status dropdown (Active/On Break/Offline), daily shift timer, break duration counter, and monthly attendance history table with branch geofence status.",
            "role_required": "All Staff",
            "credentials_required": "Browser Location Permissions: Employee must allow browser location access when checking in."
        },
        "fields": [
            ("Check-In Time", "Timestamp when daily work started.", "e.g., 09:02 AM"),
            ("Check-Out Time", "Timestamp when work finished.", "e.g., 06:15 PM"),
            ("Break Duration", "Total minutes spent in 'On Break' state.", "e.g., 45 minutes"),
            ("Geofence Verification", "Status of location verification against branch coordinates.", "Within Range / Remote Check-in")
        ],
        "after_submission": "Saves daily attendance record and updates your working status across the company.",
        "notifications": "Immediate Event-Triggered: Daily check-in and check-out times are logged immediately in the user's shift record.",
        "rules": "Mandatory Presence Rule: Performing any customer action (saving calls, creating quotes, recording payments, logging visits) requires your status to be set to 'Active'."
    },
    {
        "id": "3.32",
        "name": "Regional State Panel (Territory Command)",
        "module": "Module 10: State Panel",
        "purpose": "A regional management dashboard for State Heads, Branch Heads, and Sales Managers to monitor unassigned enquiries, rep workloads, and quotation pipelines.",
        "who_can_access": "State Heads, Branch Heads, and Sales Managers (scoped strictly to their assigned state or branch).",
        "where_to_click": "Click '10 State Panel' in the left-hand navigation sidebar.",
        "steps": [
            "Click '10 State Panel' in the sidebar.",
            "Review Regional KPIs: 'Unassigned Leads', 'Overdue Calls', 'Missed Callbacks', and 'Active Regional Pipeline'.",
            "Inspect the 'Unassigned Leads Queue': Check new enquiries awaiting salesperson assignment.",
            "Click the 'Reassign' button on any unassigned lead row and choose an available sales engineer.",
            "Review the 'Sales Overview' table comparing rep call volumes, open quotes, and win rates.",
            "Review the 'Employee Workload & Capacity' table to see which reps are close to their daily call limits.",
            "To onboard a new local sales or service engineer, click '+ Add Team Member' in the top right."
        ],
        "image": r"c:\Users\91944\tp_crm\state_head_dashboard.png",
        "caption": "Figure 3.32: State Head Regional Panel showing regional KPI stat cards, unassigned leads queue, and team capacity monitoring.",
        "fields": [
            ("Unassigned Leads", "Count of new enquiries awaiting sales rep assignment.", "e.g., 3 leads (Requires dispatch)"),
            ("Overdue Calls", "Customer follow-ups that have exceeded their scheduled time.", "e.g., 1 call"),
            ("Rep Capacity", "Current pending calls compared against maximum allowed cap.", "e.g., 7 / 10 calls (70% capacity)")
        ],
        "after_submission": "Reassigning an enquiry immediately assigns the lead and starts the representative's response countdown timer.",
        "notifications": "Immediate Event-Triggered: Reassigning a customer enquiry immediately delivers a 'Lead Routed' notification to the newly assigned sales representative.",
        "rules": "State Heads can only view and reassign enquiries within their own assigned state territory."
    },
    {
        "id": "3.33",
        "name": "Team Management & Daily Oversight (My Team)",
        "module": "Module 10: My Team",
        "purpose": "An operational oversight board for Sales Managers and Branch Heads to monitor direct reports' daily phone calls, completed tasks, and won orders.",
        "who_can_access": "Sales Managers, Branch Heads, and Super Admin.",
        "where_to_click": "Click '10 My Team' in the left-hand navigation sidebar.",
        "steps": [
            "Click '10 My Team' in the sidebar.",
            "Review the Team Summary figures: Total Reps, Active Today, Team Calls Logged, and Won Orders.",
            "Inspect the Team Roster table: Sales Engineer Name, Presence Status, Calls Today, Pending Tasks, Open Quotations, and Won Revenue.",
            "Click on an individual representative's name to view their specific customer leads.",
            "Identify overloaded representatives and rebalance leads to less-loaded colleagues."
        ],
        "image": r"c:\Users\91944\tp_crm\sales_manager_team_panel.png",
        "caption": "Figure 3.33: My Team Oversight View showing team call volumes, rep capacity, and pipeline conversions.",
        "fields": [
            ("Team Member", "Name and email of reporting sales representative.", "e.g., Kavita Reddy (Sales Engineer)"),
            ("Presence Status", "Current working status.", "Active, On Break, Offline"),
            ("Calls Today", "Total customer phone calls logged during today's shift.", "e.g., 18 calls"),
            ("Pending Tasks", "Overdue or scheduled follow-ups awaiting completion.", "e.g., 4 tasks")
        ],
        "after_submission": "Reviewing team metrics does not alter data. Rebalancing leads updates the respective customer records.",
        "notifications": "Scheduled Background Sweep: The My Team dashboard updates team metrics and reflects SLA warnings generated by periodic background sweeps.",
        "rules": "Managers should hold a 15-minute morning briefing using the My Team screen to set daily call priorities."
    },
    {
        "id": "3.34",
        "name": "Channel Partners & Dealer 360",
        "module": "Module 10: Dealers",
        "purpose": "Manages commercial partnerships with authorized machinery dealers and regional distributors, tracking agreements, authorized machine lines, commissions, and customer leads.",
        "who_can_access": "Super Admin, State Heads, Branch Heads, and Sales Managers.",
        "where_to_click": "Click '10 Dealers' in the left-hand navigation sidebar.",
        "steps": [
            "Open '10 Dealers' from the sidebar.",
            "Click the '+ Add Dealer' button.",
            "Enter Partner Name, Partner Type ('Authorized Dealer' or 'Regional Distributor'), Operating State, and Contact details.",
            "Enter GST Number, Commission Rate (e.g., 5.0%), and authorized Credit Limit in Rupees (₹).",
            "Select Authorized Products (e.g., Auto Pouch Packing Machine, Carton Sealer).",
            "Assign a Technopac Relationship Sales Representative.",
            "Click 'Save Partner'.",
            "Click on any dealer row to open 'Dealer 360' to view partner profile, attributed customer leads, won orders, and commission balance."
        ],
        "image": None,
        "placeholder": {
            "title": "Dealer 360 Channel Partner Profile & Commission Ledger",
            "page_nav": "Sidebar -> 10 Dealers -> Click Dealer Row -> Dealer 360 View",
            "exact_screen": "Dealer 360 Comprehensive Partner Overview",
            "what_to_capture": "Dealer profile panel, commission percentage rate, credit limit, attributed customer leads table, won orders list, and KYC agreement document list.",
            "role_required": "State Head / Super Admin",
            "credentials_required": "None — Standard internal CRM partner management feature"
        },
        "fields": [
            ("Partner Name", "Official business name of dealership.", "e.g., Apex Packaging Solutions (Mandatory)"),
            ("Partner Type", "Commercial tier.", "Authorized Dealer, Regional Distributor"),
            ("Commission Rate (%)", "Agreed percentage earned on machinery sales.", "e.g., 5.0% (Mandatory)"),
            ("Credit Limit (₹)", "Approved credit exposure for equipment orders.", "e.g., ₹20,00,000"),
            ("Assigned Sales Rep", "Technopac sales engineer managing the relationship.", "Select representative")
        ],
        "after_submission": "Creates the dealer profile; future customer enquiries originating from this partner are automatically credited to their ledger.",
        "notifications": "Immediate Event-Triggered: Approving a channel partner immediately delivers a 'Dealer Activated' notification to the assigned Relationship Sales Representative.",
        "rules": "Commission is calculated on the net equipment value excluding taxes and freight charges."
    },
    {
        "id": "3.35",
        "name": "Digital Marketing Campaigns & Spend Tracking",
        "module": "Module 20: Marketing",
        "purpose": "Used by marketing specialists to propose ad campaigns, log actual vendor advertising expenses, and track leads generated to calculate Return on Ad Spend (ROAS).",
        "who_can_access": "Sub Marketers, State Heads, Branch Heads, Sales Managers, and Super Admin.",
        "where_to_click": "Click '20 Marketing' in the left-hand navigation sidebar.",
        "steps": [
            "Open '20 Marketing' from the sidebar.",
            "Click the '+ Request Campaign' button.",
            "Enter Campaign Title, Channel ('Google Ads', 'Social Media', 'IndiaMART', 'Trade Show', 'Email'), Target Product, State, Budget Requested (₹), and Dates.",
            "Click 'Submit Request'.",
            "State Head / Super Admin reviews and approves the budget.",
            "When running ads: Click 'Log Spend' to record actual vendor payments and invoice numbers.",
            "The CRM tracks incoming website leads with matching campaign tags to calculate real Cost Per Lead (CPL) and Return on Ad Spend (ROAS)."
        ],
        "image": None,
        "placeholder": {
            "title": "Digital Marketing Campaign Management & Spend Logger",
            "page_nav": "Sidebar -> 20 Marketing -> Click '+ Request Campaign' / 'Log Spend'",
            "exact_screen": "Marketing Campaigns Dashboard & Log Spend Dialog",
            "what_to_capture": "Campaign cards showing Marketing Channel, Approved Budget, Real Spend logged, Inbound Leads count, Attributed Revenue, ROAS multiple (e.g. 8.4x), and Log Spend entry popup.",
            "role_required": "Sub Marketer / State Head",
            "credentials_required": "None for manual tracking — Standard internal CRM marketing feature. (Note: Direct automatic ad spend sync from Google/Meta ad accounts is not connected; expenses are entered via Log Spend)."
        },
        "fields": [
            ("Campaign Title", "Name of the advertising campaign.", "e.g., Pouch Packing Monsoon Promo 2026"),
            ("Marketing Channel", "Advertising platform.", "Google Ads, Social Media, IndiaMART, Email, Trade Show"),
            ("Budget Requested (₹)", "Planned advertising expenditure.", "e.g., ₹1,50,000 (Mandatory)"),
            ("Attributed Leads", "Count of enquiries captured bearing matching campaign tags.", "Tracked automatically"),
            ("ROAS Multiple", "Machinery sales revenue generated divided by ad spend.", "e.g., 8.4x (Revenue / Spend)")
        ],
        "after_submission": "Saves campaign, records advertising expenditure, and links to customer conversion reports.",
        "notifications": "Immediate Event-Triggered: Submitting a promotional proposal immediately sends a 'Campaign Budget Requested' notification to the State Head / Super Admin.",
        "rules": "Digital advertising web links should include standard campaign tags (e.g. source and campaign name) so the CRM can automatically attribute incoming web leads."
    },
    {
        "id": "3.36",
        "name": "Accounts & Order Payment Ledger",
        "module": "Module 18: Accounts / Finance / Module 05: Orders",
        "purpose": "The commercial financial ledger for setting payment terms, recording customer payments (advance, pre-dispatch, commissioning balance), and reconciling bank references.",
        "who_can_access": "Accounts / Finance, Super Admin, State Heads, and Sales Managers.",
        "where_to_click": "Click '18 Accounts / Finance' in the left-hand navigation sidebar (or open via '05 Orders' -> 'Payment Ledger').",
        "steps": [
            "Open '18 Accounts / Finance' from the sidebar.",
            "Review the financial ledger: Order ID, Customer Name, Total Order Value (₹), Amount Paid (₹), Balance Due (₹), and Payment Status.",
            "To record a customer payment: Click the 'Record Payment' button on that order row.",
            "In the 'Record Payment' popup, enter Payment Amount in Rupees (₹).",
            "Select Payment Type: 'Advance', 'Balance', or 'Full'.",
            "Select Payment Method: 'Bank Transfer / NEFT', 'RTGS', 'Cheque', 'UPI', 'Cash', or 'Credit / Debit Card'.",
            "Enter the Bank Reference / UTR / Cheque Number.",
            "Select the Payment Date and enter optional bank account notes.",
            "Click the blue 'Record Payment' button.",
            "The system updates the customer's balance and marks the order 'Paid' when balance reaches zero."
        ],
        "image": None,
        "placeholder": {
            "title": "Accounts Multi-Tranche Payment Entry Window",
            "page_nav": "Sidebar -> 18 Accounts / Finance -> Click 'Record Payment'",
            "exact_screen": "Customer Payment Entry Dialog & Transaction History",
            "what_to_capture": "Payment popup with Order info summary, Amount (₹) input, Type selector (Advance/Balance/Full), Payment Method dropdown, Reference / UTR / Cheque No. field, Payment Date picker, and blue 'Record Payment' button.",
            "role_required": "Accounts / Finance",
            "credentials_required": "None — Standard internal CRM financial ledger feature. (Note: Data can be exported via CSV for entry into external accounting software like Tally or SAP; direct automatic ERP sync is not connected)."
        },
        "fields": [
            ("Order Reference", "The customer machinery order being paid for.", "e.g., ORD-0008 — Evergreen Spices"),
            ("Payment Amount (₹)", "Financial amount received in bank.", "e.g., ₹5,80,000 (Mandatory)"),
            ("Payment Type", "Contract payment milestone.", "Advance, Balance, Full"),
            ("Payment Method", "Banking instrument used.", "Bank Transfer / NEFT, RTGS, Cheque, UPI, Cash"),
            ("Reference / UTR No.", "Bank electronic transaction reference or cheque number.", "e.g., UTR-HDFC-9948201 (Mandatory)"),
            ("Balance Remaining (₹)", "Outstanding customer liability.", "Calculated automatically")
        ],
        "after_submission": "Updates order payment balance, marks order Paid when balance reaches zero, and logs the receipt in the customer history.",
        "notifications": "Immediate Event-Triggered: Recording a customer payment immediately delivers a 'Payment Recorded' notification to the Lead Owner and Accounts Lead. Scheduled Background Sweep: Balances pending past 30 days are evaluated during periodic background sweeps, which alert the Accounts Lead and State Head.",
        "rules": "Entering a bank transaction reference or UTR number is mandatory for electronic transfers to prevent duplicate ledger entries."
    }
]
