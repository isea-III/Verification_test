// NEW: State for the name autocomplete and pending verification requests.
const NAME_SEARCH_MIN_LENGTH = 2;
const NAME_SEARCH_DELAY = 350;
let nameSearchTimer;
let nameSearchController;
let nameSearchVersion = 0;
let verificationVersion = 0;
let nameMatches = [];
let activeNameIndex = -1;
let participantSelected = false;

// Function to populate the dropdown
function initializeDropdown() {
    const selectElement = document.getElementById('eventSelect');
    
    // Safety check to ensure the dropdown exists
    if (!selectElement) return; 

    // Check if config loaded successfully
    if (typeof PORTAL_CONFIG !== 'undefined') {
        // Prevent duplicate options if called multiple times
        selectElement.innerHTML = '<option value="">Select Event / Program</option>';

        for (const [key, program] of Object.entries(PORTAL_CONFIG)) {
            const option = document.createElement('option');
            option.value = key;
            option.textContent = program.title;
            selectElement.appendChild(option);
        }
    } else {
        console.error("PORTAL_CONFIG not found. Check if config.js is loading correctly.");
    }

    // Initialize only the newly added name-search controls.
    initializeNameSearch();
}

// Detect if DOM is already loaded due to dynamic script injection
if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initializeDropdown);
} else {
    initializeDropdown(); // Run immediately if DOM is already parsed
}

// Handle UI updates when the dropdown changes
function handleEventSelection() {
    const eventKey = document.getElementById("eventSelect").value;
    const certInput = document.getElementById("certNo");
    const resultDiv = document.getElementById("result");
    const eventTitle = document.getElementById("eventTitle");
    const eventSubTitle = document.getElementById("eventSubTitle");
    const eventLogo = document.getElementById("eventLogo");
    const header = document.getElementById("header");

    // Cancel the previous event's pending requests and reset name search.
    verificationVersion++;
    resetNameSearch();
    const canSearchNames = Boolean(eventKey && PORTAL_CONFIG[eventKey]?.nameSearchEnabled);
    document.getElementById("nameSearchSection").hidden = !canSearchNames;
    document.getElementById("nameInput").disabled = !canSearchNames;

    certInput.value = "";
    resultDiv.innerHTML = "";

    if (eventKey && PORTAL_CONFIG[eventKey]) {
        certInput.disabled = false;
        const details = PORTAL_CONFIG[eventKey];

        eventTitle.textContent = details.title;
        eventSubTitle.textContent = "Motilal Nehru National Institute of Technology Allahabad";
        
        eventTitle.style.color = "white";
        eventSubTitle.style.color = "white";

        header.style.borderBottom = `15px solid ${details.color || '#002147'}`;

        if (details.logo) {
            eventLogo.src = details.logo;
            eventLogo.style.display = "block";
        } else {
            eventLogo.style.display = "none";
        }
    } else {
        certInput.disabled = true;
        
        eventTitle.textContent = "ISEA Phase-III & MNNIT Allahabad";
        eventSubTitle.textContent = "Select an event below to verify";
        eventLogo.style.display = "none";
        header.style.borderBottom = "none";
    }
}

// Perform Verification Fetch
async function verifyCertificate(selectedCertificateNo) {
    const eventKey = document.getElementById("eventSelect").value;
    // Manual verification still reads the original certificate-number input.
    // Name selection passes the number internally, without requiring user input.
    const isNameSelection = typeof selectedCertificateNo === "string";
    const certNo = isNameSelection
        ? selectedCertificateNo.trim()
        : document.getElementById("certNo").value.trim();
    const resultDiv = document.getElementById("result");

    if (!eventKey) return alert("Please select an event.");
    if (!certNo) return alert("Please enter a Certificate Number.");

    if (!isNameSelection) resetNameSearch();
    const requestVersion = ++verificationVersion;

    resultDiv.innerHTML = `
        <div class="verify-card">
            <div class="spinner"></div>
            <h3>Verifying Certificate</h3>
            <p style="color:#666;">Please wait while we check our secure records...</p>
        </div>
    `;

    const currentProgram = PORTAL_CONFIG[eventKey];

    try {
        const response = await fetch(`${currentProgram.apiUrl}?certNo=${encodeURIComponent(certNo)}`);
        const data = await response.json();
        if (requestVersion !== verificationVersion) return;
        renderResult(data);
    } catch (error) {
        if (requestVersion !== verificationVersion) return;
        resultDiv.innerHTML = `
            <div class="card">
                <div class="notfound">❌ Unable to connect to verification server. Please try again later.</div>
            </div>
        `;
        console.error("Fetch API Error:", error);
    }
}

// Render HTML for results
function renderResult(data) {
    if (data.found) {
        const timestamp = String(data.mergeStatus ?? "").split("Timestamp:")[1]?.trim() || "";

        document.getElementById("result").innerHTML = `
        <div class="card">
            <div class="status">✓ CERTIFICATE VERIFIED</div>
            <table>
                <tr><td>Name</td><td>${escapeCertificateText(data.name || 'N/A')}</td></tr>
                <tr><td>Institute</td><td>${escapeCertificateText(data.institute || 'N/A')}</td></tr>
                <tr><td>Certificate Number</td><td>${escapeCertificateText(data.certificateNo || 'N/A')}</td></tr>
                <tr><td>Email</td><td>${escapeCertificateText(data.email || 'N/A')}</td></tr>
                <tr><td>Department</td><td>${escapeCertificateText(data.department || 'N/A')}</td></tr>
                <tr><td>Designation</td><td>${escapeCertificateText(data.designation || 'N/A')}</td></tr>
                <tr><td>E-ID /E-Topic</td><td>${escapeCertificateText(data.employeeId || 'N/A')}</td></tr>
                <tr><td>Role</td><td>${escapeCertificateText(data.role || 'N/A')}</td></tr>
                ${timestamp ? `<tr><td>Created On</td><td>${escapeCertificateText(timestamp)}</td></tr>` : ''}
            </table>
            
            <div class="actions">
                
                <button class="btn" onclick="alert('For any correction requests, please email isea@mnnit.ac.in. Your requested corrections will be made within 2–3 working days.')">
    Request Correction
</button>
                ${data.mergedDocId ? `<a class="btn" href="https://drive.google.com/uc?export=download&id=${encodeURIComponent(data.mergedDocId)}" target="_blank" rel="noopener noreferrer">📥 Download Certificate</a>` : ''}
            </div>
        </div>
        `;
    } else {
        document.getElementById("result").innerHTML = `
        <div class="card">
            <div class="notfound">❌ Certificate Number Not Found</div>
        </div>
        `;
    }
}


// =====================================================
// NEW: NAME AUTOCOMPLETE
// Compatible with doGet(e) → searchNames(e.parameter.q).
// =====================================================

// Render Sheet data as text without changing the existing certificate layout.
function escapeCertificateText(value) {
    return String(value).replace(/[&<>"']/g, character => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;",
        '"': "&quot;", "'": "&#39;"
    })[character]);
}

function initializeNameSearch() {
    const nameInput = document.getElementById("nameInput");
    const section = document.getElementById("nameSearchSection");
    const list = document.getElementById("nameSuggestions");

    nameInput.addEventListener("input", queueNameSearch);
    nameInput.addEventListener("keydown", handleNameSearchKeys);
    nameInput.addEventListener("focus", () => {
        if (!participantSelected && nameInput.value.trim().length >= NAME_SEARCH_MIN_LENGTH) {
            queueNameSearch();
        }
    });

    // Keep focus on the search field while choosing a suggestion with a mouse.
    list.addEventListener("mousedown", event => event.preventDefault());

    // Allow a tap/click to select an option before handling focus leaving the input.
    nameInput.addEventListener("blur", () => {
        setTimeout(() => {
            if (!section.contains(document.activeElement)) cancelNameSearch();
        }, 180);
    });

    // Clicking outside the new name-search area closes pending suggestions.
    document.addEventListener("click", event => {
        if (!section.contains(event.target)) cancelNameSearch();
    });

    // Manual certificate typing should not leave a previous name selection active.
    document.getElementById("certNo").addEventListener("input", resetNameSearch);
}

function setNameSearchMessage(message) {
    document.getElementById("nameSearchMessage").textContent = message;
}

function closeNameSuggestions() {
    nameMatches = [];
    activeNameIndex = -1;
    const list = document.getElementById("nameSuggestions");
    const input = document.getElementById("nameInput");
    list.replaceChildren();
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
}

function cancelNameSearch() {
    nameSearchVersion++;
    clearTimeout(nameSearchTimer);
    if (nameSearchController) nameSearchController.abort();
    closeNameSuggestions();
    setNameSearchMessage("");
}

function resetNameSearch() {
    participantSelected = false;
    cancelNameSearch();
    document.getElementById("nameInput").value = "";
    setNameSearchMessage("");
}

function queueNameSearch() {
    participantSelected = false;
    cancelNameSearch();

    const input = document.getElementById("nameInput");
    const query = input.value.trim();
    const eventKey = document.getElementById("eventSelect").value;
    const program = PORTAL_CONFIG[eventKey];

    if (input.disabled || !program?.nameSearchEnabled) return;

    // A new name search invalidates any previous certificate lookup.
    verificationVersion++;
    document.getElementById("certNo").value = "";
    document.getElementById("result").innerHTML = "";

    if (query.length < NAME_SEARCH_MIN_LENGTH) {
        setNameSearchMessage(query ? "Please enter at least 2 letters." : "");
        return;
    }

    // Debounce to avoid sending a request for every keystroke.
    setNameSearchMessage("Searching for matching names...");
    const requestVersion = nameSearchVersion;
    nameSearchTimer = setTimeout(() => {
        fetchNameSuggestions(program, query, requestVersion);
    }, NAME_SEARCH_DELAY);
}

async function fetchNameSuggestions(program, query, requestVersion) {
    nameSearchController = new AbortController();

    try {
        const url = `${program.apiUrl}?action=searchNames&q=${encodeURIComponent(query)}`;
        const response = await fetch(url, { signal: nameSearchController.signal });
        if (!response.ok) throw new Error("Name search request failed.");

        const data = await response.json();
        if (requestVersion !== nameSearchVersion) return;

        // Expected response from the supplied Apps Script:
        // { ok: true, matches: [{name, institute, certificateNo}], hasMore: false }
        if (!data || data.ok === false || !Array.isArray(data.matches)) {
            throw new Error("Name search API is unavailable for this event.");
        }

        nameMatches = data.matches.filter(item =>
            item && String(item.name || "").trim() &&
            String(item.certificateNo || "").trim()
        ).slice(0, 12);

        if (nameMatches.length === 0) {
            setNameSearchMessage("No matching participant names found.");
            return;
        }

        renderNameSuggestions();
        setNameSearchMessage(data.hasMore
            ? "Showing the first 12 matches. Type more letters to narrow your search."
            : "Select your name to verify and download your certificate.");

    } catch (error) {
        if (error.name === "AbortError" || requestVersion !== nameSearchVersion) return;
        closeNameSuggestions();
        setNameSearchMessage("Name search could not connect. Please retry or use your certificate number.");
        console.error("Name Search API Error:", error);
    }
}

function renderNameSuggestions() {
    const list = document.getElementById("nameSuggestions");
    const input = document.getElementById("nameInput");
    list.replaceChildren();
    activeNameIndex = -1;

    nameMatches.forEach((item, index) => {
        const option = document.createElement("li");
        option.id = "participant-option-" + index;
        option.setAttribute("role", "option");
        option.setAttribute("aria-selected", "false");

        const name = document.createElement("span");
        name.className = "name-suggestion-name";
        name.textContent = item.name;

        const details = document.createElement("span");
        details.className = "name-suggestion-details";
        details.textContent = [item.institute, item.certificateNo].filter(Boolean).join(" · ");

        option.append(name, details);
        option.addEventListener("click", () => selectParticipant(item));
        list.appendChild(option);
    });

    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
}

function selectParticipant(item) {
    participantSelected = true;
    cancelNameSearch();
    document.getElementById("nameInput").value = item.name;
    document.getElementById("certNo").value = "";
    setNameSearchMessage("");

    // Reuse your ORIGINAL certificate-number verification and result display.
    // The certificate number is passed internally; no manual entry is needed.
    verifyCertificate(String(item.certificateNo));
}

function handleNameSearchKeys(event) {
    if (event.key === "Escape") {
        cancelNameSearch();
        setNameSearchMessage("");
        return;
    }

    if (!nameMatches.length) return;

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const direction = event.key === "ArrowDown" ? 1 : -1;

        activeNameIndex = activeNameIndex === -1
            ? (direction === 1 ? 0 : nameMatches.length - 1)
            : (activeNameIndex + direction + nameMatches.length) % nameMatches.length;

        const options = document.getElementById("nameSuggestions").children;
        Array.from(options).forEach((option, index) => {
            option.setAttribute("aria-selected", String(index === activeNameIndex));
        });

        const selected = options[activeNameIndex];
        document.getElementById("nameInput").setAttribute("aria-activedescendant", selected.id);
        selected.scrollIntoView({ block: "nearest" });

    } else if (event.key === "Enter" && activeNameIndex >= 0) {
        event.preventDefault();
        selectParticipant(nameMatches[activeNameIndex]);
    }
}
