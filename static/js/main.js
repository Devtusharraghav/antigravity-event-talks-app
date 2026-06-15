// State Management
let notesData = [];      // Raw notes from Flask API
let parsedUpdates = [];  // Flat list of individual updates
let selectedUpdateId = null;

const filters = {
    search: '',
    type: 'all',
    sort: 'newest'
};

// DOM Elements
const feedLoading = document.getElementById('feed-loading');
const feedError = document.getElementById('feed-error');
const feedEmpty = document.getElementById('feed-empty');
const feedList = document.getElementById('feed-list');
const errorMessage = document.getElementById('error-message');
const btnRetry = document.getElementById('btn-retry');
const btnRefresh = document.getElementById('btn-refresh');
const syncTimeText = document.getElementById('sync-time-text');
const searchInput = document.getElementById('search-input');
const sortSelect = document.getElementById('sort-select');
const typeFilters = document.getElementById('type-filters');

// Stats Elements
const statTotalDays = document.getElementById('stat-total-days');
const statTotalNotes = document.getElementById('stat-total-notes');
const statFeatures = document.getElementById('stat-features');
const statChanges = document.getElementById('stat-changes');
const statDeprecations = document.getElementById('stat-deprecations');
const statOthers = document.getElementById('stat-others');

// Modal Elements
const tweetModal = document.getElementById('tweet-modal');
const modalTitle = document.getElementById('modal-title');
const modalPreviewBadge = document.getElementById('modal-preview-badge');
const modalPreviewDate = document.getElementById('modal-preview-date');
const tweetTextarea = document.getElementById('tweet-textarea');
const charCounter = document.getElementById('char-counter');
const charWarning = document.getElementById('char-warning');
const btnCloseModal = document.getElementById('btn-close-modal');
const btnCancelTweet = document.getElementById('btn-cancel-tweet');
const btnPostTweet = document.getElementById('btn-post-tweet');

// Initialize App
document.addEventListener('DOMContentLoaded', () => {
    fetchReleaseNotes(false);
    setupEventListeners();
});

// Event Listeners Setup
function setupEventListeners() {
    // Refresh & Retry
    btnRefresh.addEventListener('click', () => fetchReleaseNotes(true));
    btnRetry.addEventListener('click', () => fetchReleaseNotes(true));

    // Search and Filter inputs
    searchInput.addEventListener('input', debounce((e) => {
        filters.search = e.target.value.trim().toLowerCase();
        renderFeed();
    }, 250));

    sortSelect.addEventListener('change', (e) => {
        filters.sort = e.target.value;
        renderFeed();
    });

    typeFilters.addEventListener('click', (e) => {
        if (e.target.classList.contains('pill')) {
            // Update active pill
            typeFilters.querySelectorAll('.pill').forEach(p => p.classList.remove('active'));
            e.target.classList.add('active');
            
            filters.type = e.target.dataset.filter;
            renderFeed();
        }
    });

    // Modal Events
    btnCloseModal.addEventListener('click', closeTweetModal);
    btnCancelTweet.addEventListener('click', closeTweetModal);
    btnPostTweet.addEventListener('click', triggerTwitterShare);
    
    // Close modal on clicking backdrop
    tweetModal.addEventListener('click', (e) => {
        if (e.target === tweetModal) closeTweetModal();
    });

    // Character counter validation on input
    tweetTextarea.addEventListener('input', updateCharCount);
}

// Fetch Notes from Backend
async function fetchReleaseNotes(forceRefresh = false) {
    try {
        setLoadingState(true);
        const url = `/api/notes?refresh=${forceRefresh}`;
        const response = await fetch(url);
        
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        
        const data = await response.json();
        if (data.status === 'error') {
            throw new Error(data.message || 'Failed to fetch release notes.');
        }

        notesData = data.notes;
        processRawNotes(notesData);
        updateStats();
        renderFeed();

        // Update Last Synced Time
        if (data.last_fetched) {
            const date = new Date(data.last_fetched);
            syncTimeText.textContent = `Synced: ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
        }
        
        setLoadingState(false);
    } catch (error) {
        console.error('Error fetching release notes:', error);
        showErrorState(error.message);
    }
}

// Process XML feed HTML contents into clean JSON objects
function processRawNotes(notes) {
    parsedUpdates = [];
    const parser = new DOMParser();

    notes.forEach((note, noteIndex) => {
        const dateText = note.title;
        const entryId = note.id;
        const entryLink = note.link;
        const contentHtml = note.content;
        
        if (!contentHtml) return;

        const doc = parser.parseFromString(contentHtml, 'text/html');
        const children = Array.from(doc.body.children);
        
        let currentType = 'Other';
        let currentElements = [];
        let updateCount = 0;

        // Loop through HTML elements to split updates by <h3> tags
        children.forEach((child) => {
            if (child.tagName === 'H3') {
                // If we already collected elements, save the previous update before starting a new one
                if (currentElements.length > 0) {
                    saveParsedUpdate(dateText, note.updated, entryLink, entryId, noteIndex, updateCount, currentType, currentElements);
                    updateCount++;
                    currentElements = [];
                }
                currentType = child.textContent.trim();
            } else {
                currentElements.push(child);
            }
        });

        // Save last update of the entry
        if (currentElements.length > 0) {
            saveParsedUpdate(dateText, note.updated, entryLink, entryId, noteIndex, updateCount, currentType, currentElements);
        }
    });
}

// Save update items into state
function saveParsedUpdate(dateText, updatedTime, baseLink, entryId, noteIndex, updateIndex, type, elements) {
    const tempDiv = document.createElement('div');
    elements.forEach(el => tempDiv.appendChild(el.cloneNode(true)));
    
    const htmlContent = tempDiv.innerHTML;
    const textContent = tempDiv.textContent || tempDiv.innerText || '';
    
    // Normalize Type
    let normalizedType = 'Other';
    const typeLower = type.toLowerCase();
    if (typeLower.includes('feature')) {
        normalizedType = 'Feature';
    } else if (typeLower.includes('change')) {
        normalizedType = 'Change';
    } else if (typeLower.includes('deprecat')) {
        normalizedType = 'Deprecation';
    } else if (typeLower.includes('notice') || typeLower.includes('security') || typeLower.includes('resolved') || typeLower.includes('issue')) {
        normalizedType = 'Other';
    } else {
        // Fallback to capitalizing the type we parsed
        normalizedType = type.charAt(0).toUpperCase() + type.slice(1);
    }

    // Create a precise hash anchor if possible
    // Google Cloud release notes page usually anchors to dates, e.g. #June_15_2026
    const anchor = dateText.replace(/[\s,]+/g, '_');
    const specificLink = baseLink.includes('#') ? baseLink : `${baseLink}#${anchor}`;

    parsedUpdates.push({
        id: `${noteIndex}-${updateIndex}`,
        originalId: entryId,
        date: dateText,
        timestamp: new Date(updatedTime),
        type: normalizedType,
        html: htmlContent,
        text: textContent,
        link: specificLink
    });
}

// Calculate and render stats in the sidebar
function updateStats() {
    const totalDays = notesData.length;
    const totalNotes = parsedUpdates.length;
    
    const features = parsedUpdates.filter(u => u.type === 'Feature').length;
    const changes = parsedUpdates.filter(u => u.type === 'Change').length;
    const deprecations = parsedUpdates.filter(u => u.type === 'Deprecation').length;
    const others = parsedUpdates.filter(u => u.type !== 'Feature' && u.type !== 'Change' && u.type !== 'Deprecation').length;

    statTotalDays.textContent = totalDays;
    statTotalNotes.textContent = totalNotes;
    statFeatures.textContent = features;
    statChanges.textContent = changes;
    statDeprecations.textContent = deprecations;
    statOthers.textContent = others;
}

// Filters, Sorts and Renders Feed Updates
function renderFeed() {
    // 1. Filter
    let filtered = parsedUpdates.filter(update => {
        // Filter by Type
        if (filters.type !== 'all') {
            const filterTypeLower = filters.type.toLowerCase();
            const updateTypeLower = update.type.toLowerCase();
            
            if (filterTypeLower === 'other') {
                // 'other' catches anything not Feature, Change, Deprecation
                if (updateTypeLower === 'feature' || updateTypeLower === 'change' || updateTypeLower === 'deprecation') {
                    return false;
                }
            } else if (updateTypeLower !== filterTypeLower) {
                return false;
            }
        }
        
        // Filter by Search text
        if (filters.search) {
            const inDate = update.date.toLowerCase().includes(filters.search);
            const inType = update.type.toLowerCase().includes(filters.search);
            const inText = update.text.toLowerCase().includes(filters.search);
            if (!inDate && !inType && !inText) {
                return false;
            }
        }
        
        return true;
    });

    // 2. Sort
    filtered.sort((a, b) => {
        if (filters.sort === 'newest') {
            return b.timestamp - a.timestamp;
        } else {
            return a.timestamp - b.timestamp;
        }
    });

    // 3. Render
    if (filtered.length === 0) {
        feedList.classList.add('hidden');
        feedEmpty.classList.remove('hidden');
        return;
    }

    feedEmpty.classList.add('hidden');
    feedList.innerHTML = '';
    
    // Group updates by date for clean visualization
    const grouped = groupUpdatesByDate(filtered);
    
    // Create DOM structure
    grouped.forEach(group => {
        const dayGroup = document.createElement('div');
        dayGroup.className = 'day-group';
        
        // Day Header
        const dayHeader = document.createElement('div');
        dayHeader.className = 'day-header';
        dayHeader.innerHTML = `
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                <line x1="16" y1="2" x2="16" y2="6"></line>
                <line x1="8" y1="2" x2="8" y2="6"></line>
                <line x1="3" y1="10" x2="21" y2="10"></line>
            </svg>
            <h3 class="day-title">${group.date}</h3>
        `;
        dayGroup.appendChild(dayHeader);
        
        // Updates Container
        const updatesContainer = document.createElement('div');
        updatesContainer.className = 'day-updates-container';
        
        group.updates.forEach(update => {
            const card = document.createElement('article');
            card.className = `update-card ${selectedUpdateId === update.id ? 'selected' : ''}`;
            card.dataset.id = update.id;
            
            // Setup card selection on click (excluding button & link clicks)
            card.addEventListener('click', (e) => {
                if (e.target.closest('.btn-card-action') || e.target.closest('a')) {
                    return; // Ignore action buttons and links
                }
                toggleCardSelection(update.id);
            });
            
            const badgeClass = `badge-${update.type.toLowerCase()}`;
            
            card.innerHTML = `
                <div class="card-meta">
                    <div class="card-tags">
                        <span class="badge ${badgeClass}">${update.type}</span>
                    </div>
                    <div class="card-select-trigger" title="Select update" role="checkbox" aria-checked="${selectedUpdateId === update.id}">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                            <polyline points="20 6 9 17 4 12"></polyline>
                        </svg>
                    </div>
                </div>
                <div class="card-content">
                    ${update.html}
                </div>
                <div class="card-actions">
                    <div class="card-actions-left">
                        <button class="btn-card-action btn-card-tweet" onclick="openTweetModalForId('${update.id}')">
                            <svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14">
                                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"></path>
                            </svg>
                            Tweet Note
                        </button>
                        <button class="btn-card-action" onclick="copyUpdateText('${update.id}')">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="14" height="14">
                                <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                            </svg>
                            Copy Text
                        </button>
                    </div>
                    <div class="source-link-container">
                        <a href="${update.link}" target="_blank" rel="noopener noreferrer">
                            Source Feed
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="12" height="12">
                                <line x1="7" y1="17" x2="17" y2="7"></line>
                                <polyline points="7 7 17 7 17 17"></polyline>
                            </svg>
                        </a>
                    </div>
                </div>
            `;
            
            updatesContainer.appendChild(card);
        });
        
        dayGroup.appendChild(updatesContainer);
        feedList.appendChild(dayGroup);
    });

    feedList.classList.remove('hidden');
}

// Group array elements by Date attribute
function groupUpdatesByDate(updates) {
    const groups = {};
    updates.forEach(u => {
        if (!groups[u.date]) {
            groups[u.date] = [];
        }
        groups[u.date].push(u);
    });

    return Object.keys(groups).map(date => {
        return {
            date: date,
            updates: groups[date]
        };
    });
}

// Select/Deselect Card
function toggleCardSelection(id) {
    const previousSelected = selectedUpdateId;
    
    if (selectedUpdateId === id) {
        selectedUpdateId = null;
    } else {
        selectedUpdateId = id;
    }
    
    // Update active visual classes in DOM
    const cards = feedList.querySelectorAll('.update-card');
    cards.forEach(card => {
        if (card.dataset.id === selectedUpdateId) {
            card.classList.add('selected');
            card.querySelector('.card-select-trigger').setAttribute('aria-checked', 'true');
        } else {
            card.classList.remove('selected');
            card.querySelector('.card-select-trigger').setAttribute('aria-checked', 'false');
        }
    });
}

// Copy update text to Clipboard
function copyUpdateText(id) {
    const update = parsedUpdates.find(u => u.id === id);
    if (!update) return;

    // Use clean plain text
    const textToCopy = `[${update.type}] BigQuery Update (${update.date}):\n${update.text}\n\nRead more: ${update.link}`;
    
    navigator.clipboard.writeText(textToCopy)
        .then(() => {
            alert('Update text copied to clipboard!');
        })
        .catch(err => {
            console.error('Failed to copy: ', err);
        });
}

// Open modal and prefill tweet text
window.openTweetModalForId = function(id) {
    // Select the card visually when clicking Tweet button
    if (selectedUpdateId !== id) {
        toggleCardSelection(id);
    }
    
    const update = parsedUpdates.find(u => u.id === id);
    if (!update) return;

    // Clear previous settings
    tweetTextarea.value = '';
    
    // Setup Modal Info
    modalPreviewBadge.textContent = update.type;
    modalPreviewBadge.className = `preview-badge badge-${update.type.toLowerCase()}`;
    modalPreviewDate.textContent = update.date;

    // Build tweet text
    // Twitter links are wrapped in t.co (counts as 23 characters). 
    // We draft the tweet: "[Badge] BQ Update: [Text snippet] [Link] #BigQuery #GoogleCloud"
    const prefix = `[${update.type}] BigQuery Release note (${update.date}):\n`;
    const suffix = `\n\nSource: ${update.link} #BigQuery #GoogleCloud`;
    
    // Calculate space left for the main text snippet
    // Twitter counts links as 23 chars, so we count update.link as 23 chars
    const linkLengthInTwitter = 23;
    const estimatedSuffixLength = suffix.length - update.link.length + linkLengthInTwitter;
    const reservedChars = prefix.length + estimatedSuffixLength;
    const maxSnippetChars = 280 - reservedChars - 5; // buffer

    let snippet = update.text;
    if (snippet.length > maxSnippetChars) {
        snippet = snippet.substring(0, maxSnippetChars) + '...';
    }

    tweetTextarea.value = `${prefix}${snippet}${suffix}`;
    updateCharCount();

    // Show modal
    tweetModal.classList.remove('hidden');
    tweetTextarea.focus();
};

function closeTweetModal() {
    tweetModal.classList.add('hidden');
}

// Update Character count & warnings
function updateCharCount() {
    const text = tweetTextarea.value;
    
    // Twitter Link length counts:
    // Regex to find links starting with http or https
    const urlRegex = /(https?:\/\/[^\s]+)/g;
    const urls = text.match(urlRegex) || [];
    
    let twitterLength = text.length;
    urls.forEach(url => {
        // Subtract actual url length and add 23 (Twitter wraps all URLs in 23-char t.co)
        twitterLength = twitterLength - url.length + 23;
    });

    charCounter.textContent = `${twitterLength} / 280`;

    if (twitterLength > 280) {
        charCounter.classList.add('danger');
        charWarning.classList.remove('hidden');
        btnPostTweet.disabled = true;
    } else {
        charCounter.classList.remove('danger');
        charWarning.classList.add('hidden');
        btnPostTweet.disabled = false;
    }
}

// Redirects user to Twitter Share Web Intent
function triggerTwitterShare() {
    const text = tweetTextarea.value;
    if (!text) return;

    const shareUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`;
    window.open(shareUrl, '_blank', 'noopener,noreferrer');
    closeTweetModal();
}

// UI State Toggles
function setLoadingState(isLoading) {
    if (isLoading) {
        btnRefresh.disabled = true;
        btnRefresh.classList.add('loading');
        
        feedLoading.classList.remove('hidden');
        feedError.classList.add('hidden');
        feedEmpty.classList.add('hidden');
        feedList.classList.add('hidden');
    } else {
        btnRefresh.disabled = false;
        btnRefresh.classList.remove('loading');
        
        feedLoading.classList.add('hidden');
    }
}

function showErrorState(msg) {
    setLoadingState(false);
    errorMessage.textContent = msg || 'An error occurred while fetching updates.';
    feedError.classList.remove('hidden');
    feedList.classList.add('hidden');
}

// Helper: Debounce inputs
function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}
