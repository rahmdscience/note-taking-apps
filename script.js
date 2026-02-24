// ==========================================
// 1. NATIVE INDEXED DB (TETAP SAMA)
// ==========================================
const DB_NAME = "iNotesNativeDB";
const STORE_NAME = "notes";

function initDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("timestamp", "timestamp");
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function dbExecute(type, callback) {
  try {
    const db = await initDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, type);
      const store = transaction.objectStore(STORE_NAME);
      const request = callback(store);
      if (request) {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      } else {
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
      }
    });
  } catch (e) {
    return null;
  }
}

async function getAllNotesFromDB() {
  const r = await dbExecute("readonly", (store) => store.getAll());
  return r || [];
}
async function saveNoteToDB(note) {
  await dbExecute("readwrite", (store) => store.put(note));
}
async function deleteNoteFromDB(id) {
  await dbExecute("readwrite", (store) => store.delete(id));
}

// ==========================================
// 2. MICRO INTERACTIONS
// ==========================================
const generateSafeId = () => {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    try {
      return crypto.randomUUID();
    } catch (e) {}
  }
  return "note-" + Date.now() + "-" + Math.random().toString(36).substr(2, 9);
};

const triggerHaptic = () => {
  const layout = document.getElementById("appLayout");
  layout.classList.add("haptic-bump");
  setTimeout(() => layout.classList.remove("haptic-bump"), 150);
};

const playSound = (type = "click") => {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.connect(gain);
    gain.connect(ctx.destination);

    if (type === "delete") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(150, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(40, ctx.currentTime + 0.15);
      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.15);
      osc.start();
      osc.stop(ctx.currentTime + 0.15);
    } else if (type === "pin") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(600, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(300, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.1, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.08);
      osc.start();
      osc.stop(ctx.currentTime + 0.08);
    } else {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(800, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(400, ctx.currentTime + 0.05);
      gain.gain.setValueAtTime(0.05, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.05);
      osc.start();
      osc.stop(ctx.currentTime + 0.05);
    }
  } catch (e) {}
};

// ==========================================
// 3. MAIN APP LOGIC
// ==========================================
document.addEventListener("DOMContentLoaded", async () => {
  let notes = [];
  let currentFilter = { type: "all", value: null };
  let currentActiveNoteId = null;
  let saveTimeout = null;

  const el = {
    appLayout: document.getElementById("appLayout"),
    notesList: document.getElementById("notesList"),
    pinnedList: document.getElementById("pinnedNotesList"),
    pinnedContainer: document.getElementById("pinnedNotesContainer"),
    unpinnedTitle: document.getElementById("unpinnedTitle"),
    emptyState: document.getElementById("emptyState"),
    searchInput: document.getElementById("searchInput"),
    newNoteBtn: document.getElementById("newNoteBtn"),
    mainNavItems: document.querySelectorAll("#mainNav .nav-item"),
    tagsNav: document.getElementById("tagsNav"),
    pageTitle: document.getElementById("pageTitle"),
    saveStatus: document.getElementById("saveStatus"),

    detailOverlay: document.getElementById("detailOverlay"),
    detailModal: document.getElementById("detailModal"),
    macCloseBtn: document.getElementById("macCloseBtn"),
    detailDoneBtn: document.getElementById("detailDoneBtn"),
    detailTitle: document.getElementById("detailTitle"),
    detailEditor: document.getElementById("detailEditor"),

    detailTagsContainer: document.getElementById("detailTagsContainer"),
    detailTagInput: document.getElementById("detailTagInput"),

    todoToggle: document.getElementById("todoToggle"),
    checklistEditor: document.getElementById("checklistEditor"),
    checklistItems: document.getElementById("checklistItems"),
    addChecklistItemBtn: document.getElementById("addChecklistItemBtn"),

    detailPinBtn: document.getElementById("detailPinBtn"),
    detailDeleteBtn: document.getElementById("detailDeleteBtn"),
    detailTimestamp: document.getElementById("detailTimestamp"),

    profileBtn: document.getElementById("profileBtn"),
    profilePopup: document.getElementById("profilePopup"),

    cmdOverlay: document.getElementById("cmdPalette"),
    cmdInput: document.getElementById("cmdInput"),
    cmdResults: document.getElementById("cmdResults"),
  };

  try {
    notes = await getAllNotesFromDB();
    renderNotes();
    const lastOpenDraftId = localStorage.getItem("appleNotes_activeDraft");
    if (lastOpenDraftId && notes.find((n) => n.id === lastOpenDraftId)) {
      openDetailView(lastOpenDraftId);
    }
  } catch (error) {
    notes = [];
    renderNotes();
  }

  const showSaveStatus = (text, keep = false) => {
    el.saveStatus.textContent = text;
    el.saveStatus.classList.add("show");
    if (!keep) setTimeout(() => el.saveStatus.classList.remove("show"), 2000);
  };

  const formatTime = (iso) => {
    const d = new Date(iso);
    return (
      d.toLocaleDateString("id-ID", { day: "numeric", month: "short" }) +
      ", " +
      d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })
    );
  };

  const isToday = (iso) => {
    const d = new Date(iso),
      t = new Date();
    return (
      d.getDate() === t.getDate() &&
      d.getMonth() === t.getMonth() &&
      d.getFullYear() === t.getFullYear()
    );
  };

  const autoExpand = (field) => {
    field.style.height = "inherit";
    field.style.height = field.scrollHeight + "px";
  };

  const isNoteEmpty = (note) => {
    if (!note) return true;
    const noTitle = !note.title || note.title.trim() === "";
    const noTags = !note.tags || note.tags.length === 0;
    if (note.isChecklist) {
      return (
        noTitle &&
        noTags &&
        (!note.checklist ||
          note.checklist.length === 0 ||
          note.checklist.every((i) => i.text.trim() === ""))
      );
    } else {
      return noTitle && noTags && (!note.content || note.content.trim() === "");
    }
  };

  // MENDAPATKAN KATEGORI UNTUK DATA-ATTRIBUTE BUKAN CLASS
  const getCategory = (tags) => {
    if (!tags) return "default";
    if (tags.includes("work")) return "work";
    if (tags.includes("personal")) return "personal";
    if (tags.includes("idea")) return "idea";
    if (tags.includes("study")) return "study";
    return "default";
  };

  const updateTagsSidebar = () => {
    const allTags = new Set();
    notes.forEach(
      (note) => note.tags && note.tags.forEach((t) => allTags.add(t))
    );
    el.tagsNav.innerHTML = Array.from(allTags)
      .sort()
      .map((tag) => {
        const category = getCategory([tag]);
        return `<button class="nav-item tag-item ${
          currentFilter.type === "tag" && currentFilter.value === tag
            ? "active"
            : ""
        }" data-category="${category}" data-tag="${tag}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path><line x1="7" y1="7" x2="7.01" y2="7"></line></svg>
                ${tag}
            </button>`;
      })
      .join("");
    document
      .querySelectorAll(".tag-item")
      .forEach((btn) =>
        btn.addEventListener("click", () =>
          switchFilter("tag", btn.dataset.tag)
        )
      );
  };

  function renderNotes(searchQuery = "") {
    el.pinnedList.innerHTML = "";
    el.notesList.innerHTML = "";

    let filteredNotes = notes.filter((n) => {
      let searchStr = (n.title || "").toLowerCase();
      if (n.isChecklist && n.checklist)
        searchStr +=
          " " +
          n.checklist
            .map((i) => i.text)
            .join(" ")
            .toLowerCase();
      else searchStr += " " + (n.content || "").toLowerCase();
      return searchStr.includes(searchQuery.toLowerCase());
    });

    if (currentFilter.type === "pinned")
      filteredNotes = filteredNotes.filter((n) => n.isPinned);
    if (currentFilter.type === "today")
      filteredNotes = filteredNotes.filter((n) => isToday(n.timestamp));
    if (currentFilter.type === "tag")
      filteredNotes = filteredNotes.filter(
        (n) => n.tags && n.tags.includes(currentFilter.value)
      );

    let titleText = "Semua Catatan";
    if (currentFilter.type === "pinned") titleText = "Disematkan";
    if (currentFilter.type === "today") titleText = "Hari Ini";
    if (currentFilter.type === "tag") titleText = "#" + currentFilter.value;
    el.pageTitle.textContent = titleText;

    if (filteredNotes.length === 0) {
      el.emptyState.style.display = "block";
      el.pinnedContainer.style.display = "none";
      el.unpinnedTitle.style.display = "none";
      return;
    }

    el.emptyState.style.display = "none";

    filteredNotes.sort((a, b) => {
      if (a.isPinned !== b.isPinned) return b.isPinned - a.isPinned;
      return new Date(b.timestamp) - new Date(a.timestamp);
    });

    let hasPinned = false,
      hasUnpinned = false;

    filteredNotes.forEach((note) => {
      const wrapper = document.createElement("div");
      wrapper.className = "swipe-wrapper";
      const background = document.createElement("div");
      background.className = "swipe-background";
      background.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>`;

      const card = document.createElement("div");
      card.className = `note-card ${
        note.id === currentActiveNoteId ? "active" : ""
      }`;
      card.dataset.id = note.id;

      // PENGGUNAAN DATA ATTRIBUTE
      const category = getCategory(note.tags);
      card.setAttribute("data-category", category);

      const todoIconSvg = note.isChecklist
        ? `<svg class="todo-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 11l3 3L22 4"></path><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path></svg>`
        : "";
      let titleDisplay = note.title || "Catatan Tanpa Judul";
      let contentDisplay = "";
      if (note.isChecklist && note.checklist && note.checklist.length > 0) {
        const checkedCount = note.checklist.filter((i) => i.checked).length;
        contentDisplay =
          `${checkedCount}/${note.checklist.length} Selesai\n` +
          note.checklist
            .slice(0, 2)
            .map((i) => (i.checked ? "✓ " : "○ ") + i.text)
            .join("\n");
      } else if (!note.isChecklist && note.content) {
        contentDisplay = note.content;
      } else {
        contentDisplay = "Kosong...";
      }

      const pinIcon = note.isPinned
        ? `<svg class="pin-icon" viewBox="0 0 24 24" fill="currentColor"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"></path></svg>`
        : "";
      const tagsHTML =
        note.tags && note.tags.length
          ? `<div class="note-tags-inline">${note.tags
              .map((t) => `<span class="tag-pill">${t}</span>`)
              .join("")}</div>`
          : "";

      card.innerHTML = `
                <div class="note-title-wrapper">${todoIconSvg}<div class="note-title">${titleDisplay}</div></div>
                ${tagsHTML}
                <div class="note-content">${contentDisplay}</div>
                <div class="note-meta"><span>${formatTime(
                  note.timestamp
                )}</span>${pinIcon}</div>
            `;

      let startX = 0,
        currentX = 0,
        pressTimer = null,
        wasLongPressed = false;
      const startPress = () => {
        wasLongPressed = false;
        pressTimer = setTimeout(async () => {
          wasLongPressed = true;
          triggerHaptic();
          playSound("pin");
          note.isPinned = !note.isPinned;
          await saveNoteToDB(note);
          renderNotes(el.searchInput.value);
        }, 500);
      };
      const cancelPress = () => clearTimeout(pressTimer);

      card.addEventListener("mousedown", startPress);
      card.addEventListener("mouseup", cancelPress);
      card.addEventListener("mouseleave", cancelPress);
      card.addEventListener("click", (e) => {
        if (!wasLongPressed) openDetailView(note.id);
      });
      card.addEventListener(
        "touchstart",
        (e) => {
          startPress();
          startX = e.touches[0].clientX;
          card.style.transition = "none";
        },
        { passive: true }
      );
      card.addEventListener(
        "touchmove",
        (e) => {
          cancelPress();
          currentX = e.touches[0].clientX;
          let moveX = currentX - startX;
          if (moveX < 0) card.style.transform = `translateX(${moveX}px)`;
        },
        { passive: true }
      );
      card.addEventListener("touchend", async () => {
        cancelPress();
        card.style.transition = "transform 0.25s var(--bezier)";
        let moveX = currentX - startX;
        if (moveX < -90) {
          card.style.transform = `translateX(-100%)`;
          triggerHaptic();
          playSound("delete");
          setTimeout(async () => {
            notes = notes.filter((n) => n.id !== note.id);
            await deleteNoteFromDB(note.id);
            renderNotes();
          }, 250);
        } else {
          card.style.transform = "translateX(0)";
        }
      });
      wrapper.appendChild(background);
      wrapper.appendChild(card);
      if (note.isPinned) {
        el.pinnedList.appendChild(wrapper);
        hasPinned = true;
      } else {
        el.notesList.appendChild(wrapper);
        hasUnpinned = true;
      }
    });

    setTimeout(() => {
      const showPinnedSection = hasPinned && currentFilter.type !== "pinned";
      el.pinnedContainer.style.display = showPinnedSection ? "block" : "none";
      el.unpinnedTitle.style.display =
        showPinnedSection && hasUnpinned ? "block" : "none";
      if (currentFilter.type === "pinned") {
        el.notesList.appendChild(el.pinnedList.cloneNode(true));
        el.pinnedList.innerHTML = "";
        el.pinnedContainer.style.display = "none";
        el.unpinnedTitle.style.display = "none";
      }
      updateTagsSidebar();
    }, 10);
  }

  const switchFilter = (type, value = null) => {
    currentFilter = { type, value };
    el.mainNavItems.forEach((btn) =>
      btn.classList.toggle("active", btn.dataset.filter === type)
    );
    renderNotes(el.searchInput.value);
  };

  const renderTagsInModal = (note) => {
    el.detailTagsContainer.innerHTML = (note.tags || [])
      .map(
        (t) =>
          `<div class="tag-box-item">${t} <span data-tag="${t}">×</span></div>`
      )
      .join("");
    el.detailTagsContainer.querySelectorAll("span").forEach((btn) => {
      btn.addEventListener("click", () => {
        note.tags = note.tags.filter((tag) => tag !== btn.dataset.tag);
        renderTagsInModal(note);
        triggerSave();
      });
    });
  };

  el.detailTagInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      const val = el.detailTagInput.value
        .trim()
        .replace(/#/g, "")
        .toLowerCase();
      if (val && currentActiveNoteId) {
        const note = notes.find((n) => n.id === currentActiveNoteId);
        if (!note.tags) note.tags = [];
        if (!note.tags.includes(val)) {
          note.tags.push(val);
          renderTagsInModal(note);
          triggerSave();
        }
      }
      el.detailTagInput.value = "";
    }
  });

  const renderChecklistUI = (note) => {
    el.checklistItems.innerHTML = "";
    if (!note.checklist) note.checklist = [];
    note.checklist.forEach((item, index) => {
      const div = document.createElement("div");
      div.className = "checklist-item";
      div.innerHTML = `
                <input type="checkbox" class="checklist-checkbox" ${
                  item.checked ? "checked" : ""
                }>
                <textarea class="checklist-input" rows="1">${
                  item.text
                }</textarea>
                <button class="checklist-remove"><svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="2" fill="none"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg></button>
            `;
      const checkbox = div.querySelector(".checklist-checkbox"),
        input = div.querySelector(".checklist-input"),
        removeBtn = div.querySelector(".checklist-remove");
      setTimeout(() => autoExpand(input), 10);
      checkbox.addEventListener("change", () => {
        item.checked = checkbox.checked;
        triggerSave();
      });
      input.addEventListener("input", () => {
        autoExpand(input);
        item.text = input.value;
        triggerSave();
      });
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          addChecklistItem(note, index + 1);
        }
      });
      removeBtn.addEventListener("click", () => {
        note.checklist.splice(index, 1);
        renderChecklistUI(note);
        triggerSave();
      });
      el.checklistItems.appendChild(div);
    });
  };

  const addChecklistItem = (note, index = -1) => {
    const newItem = { text: "", checked: false };
    if (index === -1) note.checklist.push(newItem);
    else note.checklist.splice(index, 0, newItem);
    renderChecklistUI(note);
    setTimeout(() => {
      const inputs = el.checklistItems.querySelectorAll(".checklist-input");
      const target = index === -1 ? inputs[inputs.length - 1] : inputs[index];
      if (target) target.focus();
    }, 50);
  };

  el.addChecklistItemBtn.addEventListener("click", () => {
    const note = notes.find((n) => n.id === currentActiveNoteId);
    if (note) addChecklistItem(note);
  });

  el.todoToggle.addEventListener("change", () => {
    const note = notes.find((n) => n.id === currentActiveNoteId);
    if (!note) return;
    note.isChecklist = el.todoToggle.checked;
    if (note.isChecklist) {
      if (note.content && note.content.trim() !== "")
        note.checklist = note.content
          .split("\n")
          .filter((l) => l.trim() !== "")
          .map((text) => ({ text, checked: false }));
      else note.checklist = [{ text: "", checked: false }];
      note.content = "";
      el.detailEditor.style.display = "none";
      el.checklistEditor.style.display = "flex";
      renderChecklistUI(note);
    } else {
      if (note.checklist && note.checklist.length > 0)
        note.content = note.checklist.map((i) => i.text).join("\n");
      else note.content = "";
      note.checklist = [];
      el.detailEditor.value = note.content;
      el.checklistEditor.style.display = "none";
      el.detailEditor.style.display = "block";
      setTimeout(() => autoExpand(el.detailEditor), 50);
    }
    triggerSave();
  });

  const openDetailView = (id) => {
    const note = notes.find((n) => n.id === id);
    if (!note) return;
    currentActiveNoteId = id;
    localStorage.setItem("appleNotes_activeDraft", id);

    el.detailTitle.value = note.title || "";
    el.detailTimestamp.textContent = formatTime(note.timestamp);
    el.detailPinBtn.classList.toggle("active", note.isPinned);

    renderTagsInModal(note);

    el.todoToggle.checked = note.isChecklist || false;
    if (note.isChecklist) {
      el.detailEditor.style.display = "none";
      el.checklistEditor.style.display = "flex";
      if (!note.checklist || note.checklist.length === 0)
        note.checklist = [{ text: "", checked: false }];
      renderChecklistUI(note);
    } else {
      el.checklistEditor.style.display = "none";
      el.detailEditor.style.display = "block";
      el.detailEditor.value = note.content || "";
    }

    // PENGGUNAAN DATA ATTRIBUTE BUKAN MENGGANTI CLASS
    const category = getCategory(note.tags);
    el.detailModal.setAttribute("data-category", category);

    el.appLayout.classList.add("modal-open");
    el.detailOverlay.classList.add("active");

    setTimeout(() => {
      if (!note.isChecklist) autoExpand(el.detailEditor);
      el.detailTitle.focus();
    }, 300);
  };

  const closeDetailView = async () => {
    localStorage.removeItem("appleNotes_activeDraft");
    const note = notes.find((n) => n.id === currentActiveNoteId);
    if (note && isNoteEmpty(note)) {
      notes = notes.filter((n) => n.id !== currentActiveNoteId);
      await deleteNoteFromDB(currentActiveNoteId);
      showSaveStatus("Catatan kosong dihapus");
    }
    el.detailOverlay.classList.remove("active");
    el.appLayout.classList.remove("modal-open");
    currentActiveNoteId = null;
    renderNotes(el.searchInput.value);
  };

  const triggerSave = () => {
    if (!currentActiveNoteId) return;
    showSaveStatus("Editing...", true);
    clearTimeout(saveTimeout);
    saveTimeout = setTimeout(async () => {
      const note = notes.find((n) => n.id === currentActiveNoteId);
      if (note) {
        note.title = el.detailTitle.value;
        if (!note.isChecklist) note.content = el.detailEditor.value;
        note.timestamp = new Date().toISOString();

        // MENGUBAH DATA-ATTRIBUTE SAAT TAG DIUPDATE (REALTIME COLOR)
        el.detailModal.setAttribute("data-category", getCategory(note.tags));
        el.detailTimestamp.textContent = formatTime(note.timestamp);

        await saveNoteToDB(note);
        showSaveStatus("Saved just now");
        updateTagsSidebar();
      }
    }, 800);
  };

  el.detailTitle.addEventListener("input", triggerSave);
  el.detailEditor.addEventListener("input", function () {
    autoExpand(this);
    triggerSave();
  });
  el.detailPinBtn.addEventListener("click", async () => {
    const note = notes.find((n) => n.id === currentActiveNoteId);
    if (note) {
      triggerHaptic();
      playSound("pin");
      note.isPinned = !note.isPinned;
      el.detailPinBtn.classList.toggle("active", note.isPinned);
      await saveNoteToDB(note);
    }
  });
  el.detailDeleteBtn.addEventListener("click", async () => {
    const noteIdToDelete = currentActiveNoteId;
    notes = notes.filter((n) => n.id !== noteIdToDelete);
    triggerHaptic();
    playSound("delete");
    await deleteNoteFromDB(noteIdToDelete);
    closeDetailView();
    showSaveStatus("Catatan dihapus");
  });
  el.macCloseBtn.addEventListener("click", closeDetailView);

  // ACTION TOMBOL SELESAI / DONE
  el.detailDoneBtn.addEventListener("click", () => {
    triggerHaptic();
    playSound("click");
    closeDetailView();
  });

  const toggleCmdPalette = () => {
    const isActive = el.cmdOverlay.classList.contains("active");
    if (isActive) {
      el.cmdOverlay.classList.remove("active");
    } else {
      el.cmdOverlay.classList.add("active");
      el.cmdInput.value = "";
      populateCmdResults();
      setTimeout(() => el.cmdInput.focus(), 100);
    }
  };
  const populateCmdResults = (query = "") => {
    const commands = [
      {
        icon: "📝",
        text: "Catatan Baru",
        action: () => {
          toggleCmdPalette();
          el.newNoteBtn.click();
        },
      },
      {
        icon: "📁",
        text: "Buka Semua Catatan",
        action: () => {
          switchFilter("all");
          toggleCmdPalette();
        },
      },
      {
        icon: "📌",
        text: "Buka Disematkan",
        action: () => {
          switchFilter("pinned");
          toggleCmdPalette();
        },
      },
      {
        icon: "☀️",
        text: "Buka Hari Ini",
        action: () => {
          switchFilter("today");
          toggleCmdPalette();
        },
      },
    ];
    const filtered = commands.filter((c) =>
      c.text.toLowerCase().includes(query.toLowerCase())
    );
    el.cmdResults.innerHTML = filtered
      .map(
        (cmd, idx) =>
          `<div class="cmd-item" data-idx="${idx}"><span>${cmd.icon}</span> ${cmd.text}</div>`
      )
      .join("");
    el.cmdResults
      .querySelectorAll(".cmd-item")
      .forEach((item) =>
        item.addEventListener("click", () =>
          filtered[item.dataset.idx].action()
        )
      );
  };
  el.cmdInput.addEventListener("input", (e) =>
    populateCmdResults(e.target.value)
  );

  el.mainNavItems.forEach((btn) =>
    btn.addEventListener("click", () => switchFilter(btn.dataset.filter))
  );
  el.newNoteBtn.addEventListener("click", async () => {
    triggerHaptic();
    playSound("click");
    const newId = generateSafeId();
    const newNote = {
      id: newId,
      title: "",
      content: "",
      tags: [],
      isChecklist: false,
      checklist: [],
      isPinned: false,
      timestamp: new Date().toISOString(),
    };
    notes.unshift(newNote);
    await saveNoteToDB(newNote);
    openDetailView(newId);
  });
  el.searchInput.addEventListener("input", (e) => renderNotes(e.target.value));
  el.profileBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    el.profilePopup.classList.toggle("show");
  });
  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      toggleCmdPalette();
    }
    if (e.key === "Escape") {
      if (el.cmdOverlay.classList.contains("active")) toggleCmdPalette();
      if (el.detailOverlay.classList.contains("active")) closeDetailView();
    }
  });
  document.addEventListener("click", (e) => {
    if (
      el.profilePopup.classList.contains("show") &&
      !el.profilePopup.contains(e.target) &&
      !el.profileBtn.contains(e.target)
    )
      el.profilePopup.classList.remove("show");
    if (
      el.cmdOverlay.classList.contains("active") &&
      !el.cmdOverlay.querySelector(".cmd-palette").contains(e.target)
    )
      toggleCmdPalette();
  });
});
