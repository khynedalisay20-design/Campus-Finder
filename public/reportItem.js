document.addEventListener("DOMContentLoaded", () => {
    const form = document.getElementById("reportForm");
    if (!form) return;

    const API_BASE = "";
    const ML_API_BASE = "";
    const IMAGE_CONFIDENCE_THRESHOLD = 0.30;
    const SYSTEM_DEFAULT_IMAGE = "directory/home.png";

    const typeButtons = document.querySelectorAll(".type-btn");
    const reportTypeInput = document.getElementById("reportTypeInput");
    const titleInput = document.getElementById("itemTitle");
    const locationInput = document.getElementById("campusLocation");
    const descInput = document.getElementById("itemDescription");
    const categorySelect = document.getElementById("itemCategory");
    const mlClassifyBtn = document.getElementById("mlClassifyBtn");
    const mlBtnLabel = mlClassifyBtn ? mlClassifyBtn.querySelector("span") : null;
    const mlMatchesSection = document.getElementById("mlMatchesSection");
    const mlMatchesList = document.getElementById("mlMatchesList");

    if (mlMatchesSection) {
        mlMatchesSection.style.display = "none";
        mlMatchesSection.remove();
    }
    if (mlMatchesList) {
        mlMatchesList.innerHTML = "";
    }

    const reporterNameInput = document.getElementById("reporterName");
    const campusEmailInput = document.getElementById("campusEmail");

    const loggedUser = JSON.parse(
        localStorage.getItem("campus_finder_user") ||
        localStorage.getItem("campusFinderUser") ||
        "{}"
    );
    if (reporterNameInput && !reporterNameInput.value && loggedUser.name) {
        reporterNameInput.value = loggedUser.name;
    }
    if (campusEmailInput && !campusEmailInput.value && loggedUser.email) {
        campusEmailInput.value = loggedUser.email;
    }
    if (reporterNameInput && !reporterNameInput.value && loggedUser.name) {
        reporterNameInput.value = loggedUser.name;
    }
    if (campusEmailInput && !campusEmailInput.value && loggedUser.email) {
        campusEmailInput.value = loggedUser.email;
    }

    const photoDropzone = document.getElementById("photoDropzone");
    const photoInput = document.getElementById("photoInput");
    const dropzoneDefault = document.getElementById("dropzoneDefault");
    const dropzoneSelected = document.getElementById("dropzoneSelected");
    const photoPreviewImg = document.getElementById("photoPreviewImg");
    const selectedFileName = document.getElementById("selectedFileName");
    const photoLabel = document.getElementById("photoLabel");

    const customModal = document.getElementById("customModal");
    const modalIconWrapper = document.getElementById("modalIconWrapper");
    const modalTitle = document.getElementById("modalTitle");
    const modalMessage = document.getElementById("modalMessage");
    const modalActionBtn = document.getElementById("modalActionBtn");

    let manualCategoryOverride = false;
    let manualTitleEdited = false;
    let imageLockedCategory = "";
    let uploadedImage = "";
    let modalCallback = null;
    let textMlTimer = null;

    function showCustomModal(title, message, type = "success", callback = null) {
        modalTitle.textContent = title;
        modalMessage.textContent = message;
        modalCallback = callback;

        if (type === "success") {
            modalIconWrapper.style.background = "rgba(16, 185, 129, 0.15)";
            modalIconWrapper.style.border = "1px solid rgba(52, 211, 153, 0.35)";
            modalIconWrapper.style.color = "#34d399";
            modalIconWrapper.innerHTML = `
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M20 6 9 17l-5-5"/>
                </svg>`;
            modalActionBtn.style.background = "#059669";
            modalActionBtn.style.color = "#ffffff";
        } else {
            modalIconWrapper.style.background = "rgba(244, 63, 94, 0.15)";
            modalIconWrapper.style.border = "1px solid rgba(244, 63, 94, 0.35)";
            modalIconWrapper.style.color = "#fb7185";
            modalIconWrapper.innerHTML = `
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="12" cy="12" r="10"/>
                    <line x1="12" x2="12" y1="8" y2="12"/>
                    <line x1="12" x2="12.01" y1="16" y2="16"/>
                </svg>`;
            modalActionBtn.style.background = "#e11d48";
            modalActionBtn.style.color = "#ffffff";
        }

        customModal.style.display = "flex";
        customModal.setAttribute("aria-hidden", "false");
    }

    modalActionBtn.addEventListener("click", () => {
        customModal.style.display = "none";
        customModal.setAttribute("aria-hidden", "true");
        if (typeof modalCallback === "function") {
            modalCallback();
        }
    });

    const NON_ITEM_WORDS = new Set([
        "s", "a", "an", "the", "is", "are", "was", "were", "has", "have", "had",
        "test", "testing", "idk", "none", "null", "na", "n/a", "asd", "qwe", "xxx",
        "item", "thing", "stuff", "something", "nothing", "lost", "found"
    ]);

    const COLOR_WORDS = [
        "black", "white", "blue", "red", "green", "gray", "grey",
        "brown", "pink", "yellow", "orange", "violet", "purple", "silver", "gold"
    ];

    const categoryKeywords = {
        electronics: {
            portalName: "Electronics",
            words: ["laptop", "macbook", "iphone", "phone", "samsung", "ipad", "tablet", "airpods", "earbuds", "headphones", "charger", "cable", "mouse", "calculator", "casio", "watch", "camera", "usb", "powerbank", "dell", "lenovo", "asus", "hp", "fan", "mini fan", "handheld fan", "desk fan", "portable fan"]
        },
        "wallets-bags": {
            portalName: "Bags & Backpacks",
            words: ["wallet", "purse", "billfold", "bag", "backpack", "jansport", "tote", "pouch", "sling", "handbag", "leather", "canvas", "umbrella", "case"]
        },
        "ids-keys": {
            portalName: "IDs & Documents",
            words: ["id", "card", "student", "license", "passport", "lanyard", "key", "keys", "keychain", "fob", "toyota", "honda", "dorm", "badge", "atm", "permit"]
        },
        books: {
            portalName: "Books & Materials",
            words: ["book", "textbook", "notebook", "binder", "folder", "paper", "thesis", "reviewer", "pencil", "pen", "ruler", "sketchbook", "manual", "chemistry", "calculus", "physics", "notes"]
        },
        clothing: {
            portalName: "Clothing",
            words: ["jacket", "hoodie", "sweater", "shirt", "uniform", "cap", "hat", "shoes", "sneakers", "coat", "scarf", "gloves", "labcoat", "jersey", "cardigan", "glasses", "sunglasses", "shades", "eyewear"]
        },
        "personal-gear": {
            portalName: "Personal Items",
            words: ["bottle", "flask", "hydro", "hydroflask", "tumbler", "aquaflask", "thermos", "mug", "lunchbox", "container", "helmet", "racket"]
        }
    };

    const ML_CATEGORY_TO_SELECT_VALUE = {
        "Electronics": "electronics",
        "Bags & Wallets": "wallets-bags",
        "Bags & Backpacks": "wallets-bags",
        "IDs & Keys": "ids-keys",
        "IDs & Documents": "ids-keys",
        "Books & Notes": "books",
        "Books & Materials": "books",
        "Clothing & Wearables": "clothing",
        "Clothing": "clothing",
        "Bottles & Personal Gear": "personal-gear",
        "Personal Items": "personal-gear"
    };

    const allKnownItemWords = new Set(
        Object.values(categoryKeywords).flatMap((cat) => cat.words)
    );

    function setCategorySafe(rawValue) {
        if (!categorySelect || !rawValue) return false;
        const mapped = ML_CATEGORY_TO_SELECT_VALUE[rawValue] || rawValue;
        const target = String(mapped).trim().toLowerCase();

        const matchedOption = Array.from(categorySelect.options).find(
            (opt) =>
                opt.value.trim().toLowerCase() === target ||
                opt.textContent.trim().toLowerCase() === target
        );

        if (!matchedOption) {
            console.warn("[Auto-Category] No matching <option> for:", rawValue, "-> mapped:", mapped);
            return false;
        }

        categorySelect.value = matchedOption.value;
        categorySelect.dispatchEvent(new Event("change", { bubbles: true }));
        console.log("[Auto-Category] Selected:", matchedOption.value, `(${matchedOption.textContent.trim()})`);
        return true;
    }

    function resetPhotoPreview() {
        uploadedImage = "";
        imageLockedCategory = "";
        if (photoInput) photoInput.value = "";
        if (photoPreviewImg) {
            photoPreviewImg.removeAttribute("src");
        }
        if (selectedFileName) {
            selectedFileName.textContent = "Click or drag to change photo";
        }
        if (dropzoneSelected) dropzoneSelected.classList.add("hidden");
        if (dropzoneDefault) dropzoneDefault.classList.remove("hidden");
    }

    function flashMlButton(labelText) {
        if (!mlBtnLabel) return;
        mlBtnLabel.textContent = labelText;
        if (mlClassifyBtn) mlClassifyBtn.classList.add("is-active");
        setTimeout(() => {
            if (mlBtnLabel) mlBtnLabel.textContent = "Run ML Auto-Classify";
            if (mlClassifyBtn) mlClassifyBtn.classList.remove("is-active");
        }, 1800);
    }

    function normalizeText(str = "") {
        return str
            .toLowerCase()
            .replace(/(.)\1{2,}/g, "$1$1")
            .replace(/[^a-z0-9\s]/g, " ")
            .replace(/\s+/g, " ")
            .trim();
    }

    function detectCategoryFromText(text = "") {
        const clean = normalizeText(text.replace(/\bminifan\b/gi, "mini fan"));
        if (!clean) return { key: "", word: "", hits: 0 };

        let bestKey = "";
        let bestWord = "";
        let bestHits = 0;

        for (const [key, data] of Object.entries(categoryKeywords)) {
            let hits = 0;
            let firstHit = "";
            for (const kw of data.words) {
                const regex = new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
                if (regex.test(clean)) {
                    hits += 1;
                    if (!firstHit) firstHit = kw;
                }
            }
            if (hits > bestHits) {
                bestHits = hits;
                bestKey = key;
                bestWord = firstHit;
            }
        }

        return { key: bestKey, word: bestWord, hits: bestHits };
    }

    function validateItemTitle(title, selectedCategoryKey = "") {
        const clean = normalizeText(title);
        const words = clean.split(/\s+/).filter(Boolean);

        if (!clean || clean.length < 2) {
            return {
                valid: false,
                message: `Please enter a valid item name (such as "Black Wallet" or "Blue Tumbler") instead of "${title.trim()}".`
            };
        }

        if (words.length === 1 && NON_ITEM_WORDS.has(words[0])) {
            return {
                valid: false,
                message: `"${title.trim()}" is not a valid item name. Please enter a real item name like a wallet, ID, calculator, or bag.`
            };
        }

        const meaningfulWords = words.filter((w) => w.length >= 2 && !NON_ITEM_WORDS.has(w));
        if (meaningfulWords.length === 0) {
            return {
                valid: false,
                message: `The title "${title.trim()}" only contains filler or non-item words. Please type a clear item name.`
            };
        }

        if (selectedCategoryKey && categoryKeywords[selectedCategoryKey]) {
            const catInfo = categoryKeywords[selectedCategoryKey];
            const matchesSelectedCat = words.some((w) =>
                catInfo.words.some((kw) => w === kw || w.startsWith(kw) || kw.startsWith(w))
            );
            const matchesAnyItem = words.some((w) =>
                Array.from(allKnownItemWords).some((kw) => w === kw || w.includes(kw))
            );

            if (!matchesSelectedCat && !matchesAnyItem && words.length <= 2) {
                return {
                    valid: false,
                    message: `"${title.trim()}" does not match "${catInfo.portalName}". Please enter a valid item name for this category or choose the matching category.`
                };
            }
        }

        return { valid: true, message: "" };
    }

    typeButtons.forEach((btn) => {
        btn.addEventListener("click", () => {
            const type = btn.dataset.reportType;
            reportTypeInput.value = type;
            typeButtons.forEach((b) => b.classList.remove("active-lost", "active-found"));
            btn.classList.add(type === "lost" ? "active-lost" : "active-found");

            if (type === "found") {
                photoLabel.innerHTML = 'ITEM PHOTO ATTACHMENT <span style="color: #f43f5e; font-weight: 800;">* (REQUIRED FOR FOUND ITEMS)</span>';
            } else {
                photoLabel.innerHTML = 'ITEM PHOTO ATTACHMENT (OPTIONAL)';
            }
        });
    });

    function syncKeywordFallback(force = false) {
        if ((manualCategoryOverride || imageLockedCategory) && !force) return;
        const combined = `${titleInput.value} ${descInput.value} ${locationInput.value}`;
        const found = detectCategoryFromText(combined);
        if (found.key) {
            setCategorySafe(found.key);
        }
    }

    async function syncCategoryFromInputs(force = false) {
        if ((manualCategoryOverride || imageLockedCategory) && !force) return;
        syncKeywordFallback(force);

        const title = titleInput.value.trim();
        const description = descInput.value.trim();
        const location = locationInput.value.trim();
        if (!title && !description && !location) return;

        try {
            const res = await fetch(`${ML_API_BASE}/api/ml/classify`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ title, description, location })
            });
            if (!res.ok) return;

            const data = await res.json();
            if ((manualCategoryOverride || imageLockedCategory) && !force) return;

            const mapped = ML_CATEGORY_TO_SELECT_VALUE[data.category] || data.category;
            if (mapped && categoryKeywords[mapped]) {
                setCategorySafe(mapped);
            }
        } catch {
            // Keep keyword fallback active when Flask ML server is unreachable
        }
    }

    function scheduleTextSync(force = false) {
        clearTimeout(textMlTimer);
        textMlTimer = setTimeout(() => {
            syncCategoryFromInputs(force);
        }, 250);
    }

    async function classifyImageViaFlask(file) {
        if (!file) return;
        try {
            flashMlButton("Scanning Image...");
            const formData = new FormData();
            formData.append("image", file);

            const res = await fetch(`${ML_API_BASE}/api/ml/classify-image`, {
                method: "POST",
                body: formData
            });

            if (!res.ok) {
                imageLockedCategory = "";

                let errorData = {};
                try {
                    errorData = await res.json();
                } catch (err) {
                    console.warn("Could not read image ML error response:", err);
                }

                console.error(
                    "Image ML Server Error:",
                    res.status,
                    errorData
                );

                flashMlButton("Image Prediction Failed");
                syncCategoryFromInputs();
                return;
            }


            const data = await res.json();
            const confidence = Number(data.confidence) || 0;
            const pct = Math.round(confidence * 100);
            const mapped = ML_CATEGORY_TO_SELECT_VALUE[data.category] || data.category;

            if (data.fallback || !mapped || !categoryKeywords[mapped] || confidence < IMAGE_CONFIDENCE_THRESHOLD) {
                imageLockedCategory = "";
                flashMlButton(data.fallback ? "Fallback Active" : `Low Conf (${pct}%)`);
                syncCategoryFromInputs();
                return;
            }

            if (!manualCategoryOverride) {
                imageLockedCategory = mapped;
                setCategorySafe(mapped);
                flashMlButton(`Image: ${data.detected_label || mapped} (${pct}%)`);

                if (data.detected_label && !manualTitleEdited) {
                    titleInput.value = data.detected_label
                        .replace(/[_-]+/g, " ")
                        .trim()
                        .replace(/\b\w/g, (c) => c.toUpperCase());
                }
            }
        } catch (err) {
            imageLockedCategory = "";
            console.warn("Image ML unavailable; text detection remains active:", err);
            syncCategoryFromInputs();
        }
    }

    function handleImageFile(file) {
        if (!file) return;
        imageLockedCategory = "";
        if (!manualTitleEdited) {
            titleInput.value = "";
        }

        const reader = new FileReader();
        reader.onload = async (e) => {
            uploadedImage = e.target.result;
            if (photoPreviewImg) {
                photoPreviewImg.src = uploadedImage;
            }
            if (selectedFileName) {
                selectedFileName.textContent = "Click or drag to change photo";
            }
            dropzoneDefault.classList.add("hidden");
            dropzoneSelected.classList.remove("hidden");

            const cleanName = normalizeText(file.name.replace(/\.[a-z0-9]+$/i, ""));
            const genericPrefixes = new Set(["img", "dsc", "photo", "pic", "image", "screenshot", "screen", "scan", "doc", "file", "tmp"]);
            const tokens = cleanName.split(/\s+/).filter((t) => !genericPrefixes.has(t) && !/^\d+$/.test(t));

            if (tokens.length > 0 && !manualCategoryOverride) {
                const detectedColor = COLOR_WORDS.find((c) => tokens.includes(c));
                const colorPrefix = detectedColor
                    ? detectedColor.charAt(0).toUpperCase() + detectedColor.slice(1) + " "
                    : "";
                const match = detectCategoryFromText(tokens.join(" "));

                if (match.key) {
                    setCategorySafe(match.key);
                }

                if (match.word && !manualTitleEdited) {
                    const itemWord = match.word.charAt(0).toUpperCase() + match.word.slice(1);
                    titleInput.value = `${colorPrefix}${itemWord}`.trim();
                }
            }

            await classifyImageViaFlask(file);
        };
        reader.readAsDataURL(file);
    }

    if (mlClassifyBtn) {
        mlClassifyBtn.addEventListener("click", () => {
            manualCategoryOverride = false;
            imageLockedCategory = "";
            if (photoInput && photoInput.files && photoInput.files[0]) {
                classifyImageViaFlask(photoInput.files[0]);
            } else {
                syncCategoryFromInputs(true);
            }
        });
    }

    titleInput.addEventListener("input", (e) => {
        if (e.isTrusted) {
            manualTitleEdited = titleInput.value.trim().length > 0;
        }
        scheduleTextSync(false);
    });
    descInput.addEventListener("input", () => scheduleTextSync(false));
    locationInput.addEventListener("input", () => scheduleTextSync(false));

    categorySelect.addEventListener("change", (e) => {
        if (!e.isTrusted) return;
        manualCategoryOverride = true;
        imageLockedCategory = "";
    });

    photoInput.addEventListener("change", () => {
        if (photoInput.files && photoInput.files[0]) {
            handleImageFile(photoInput.files[0]);
        }
    });

    photoDropzone.addEventListener("dragover", (e) => {
        e.preventDefault();
        photoDropzone.classList.add("drag-over");
    });

    photoDropzone.addEventListener("dragleave", () => {
        photoDropzone.classList.remove("drag-over");
    });

    photoDropzone.addEventListener("drop", (e) => {
        e.preventDefault();
        photoDropzone.classList.remove("drag-over");
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
            handleImageFile(e.dataTransfer.files[0]);
        }
    });

    form.addEventListener("submit", async (e) => {
        e.preventDefault();

        const title = titleInput.value.trim();
        const location = locationInput.value.trim();
        const description = descInput.value.trim();
        const categoryKey = categorySelect.value || "electronics";
        const type = reportTypeInput.value;
        const reporterName = reporterNameInput.value.trim() || loggedUser.name || "CSUCC Student";
        const campusEmail = (campusEmailInput.value.trim() || loggedUser.email || "").trim().toLowerCase();

        if (!title || !location || !description) return;

        const titleCheck = validateItemTitle(title, categoryKey);
        if (!titleCheck.valid) {
            showCustomModal(
                "Invalid Item Name",
                titleCheck.message,
                "error",
                () => { titleInput.focus(); }
            );
            return;
        }

        if (type === "found" && !uploadedImage) {
            showCustomModal(
                "Action Blocked",
                "You must upload a photo of the item when reporting a 'Found' item to verify physical custody.",
                "error",
                () => { photoDropzone.scrollIntoView({ behavior: "smooth", block: "center" }); }
            );
            return;
        }


        const supabase = window.supabaseClient;
        if (!supabase) {
            showCustomModal("Database Error", "Supabase connection (window.supabaseClient) is not loaded.", "error");
            return;
        }

        const repId = `REP-${Math.floor(1000 + Math.random() * 9000)}`;
        const catInfo = categoryKeywords[categoryKey] || categoryKeywords.electronics;

        const newItem = {
            id: repId,
            type: type,
            title: title,
            description: description,
            location: location,
            category: catInfo.portalName,
            status: "open",
            image: uploadedImage || SYSTEM_DEFAULT_IMAGE,
            reporter_name: reporterName,
            contact_email: campusEmail,
            user_email: campusEmail
        };

        const { error } = await supabase
            .from("items")
            .insert([newItem]);



        if (error) {
            console.error("Supabase Insertion Error:", error);
            showCustomModal("Submission Failed", error.message, "error");
            return;
        }


        resetPhotoPreview();
        manualTitleEdited = false;

        showCustomModal(
            "Report Submitted",
            `Report ${repId} was successfully saved to Supabase!`,
            "success",
            () => { window.location.href = type === "lost" ? "myreports.html" : "index.html"; }
        );
    });
});