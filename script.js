
import { auth, db } from "./firebase.js";

import {
    signInWithEmailAndPassword,
    signOut,
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";

import {
    collection, addDoc, getDocs, doc, updateDoc, deleteDoc, query, where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

// =====================================
// 基本設定・状態
// =====================================
const ADMIN_UID = "0hQ2UciM51gfR2b43B9hr0vIhKH2";
const SAVE_KEY = "mysteryGameSaves";

let currentAdmin = null;
let currentStory = null;
let stepIndex = 0;
let contentIndex = 0;
let pausedScreen = null;
let hintCount = 0;
let furthestStepIndex = 0;
let puzzleAnswers = {};
let solvedPuzzles = {};
let hintSteps = {};
let stories = [];
let editingStoryId = null;

const $ = selector => document.querySelector(selector);

const storyList = $("#story-list");
const menuScreen = $("#menu-screen");
const storyScreen = $("#story-screen");
const puzzleScreen = $("#puzzle-screen");
const pauseScreen = $("#pause-screen");
const clearScreen = $("#clear-screen");
const adminLoginScreen = $("#admin-login-screen");
const adminScreen = $("#admin-screen");
const editorScreen = $("#editor-screen");

const demoStories = [];

// =====================================
// 共通関数
// =====================================
function showScreen(screen) {
    if (!screen) {
        console.error("表示する画面が見つかりません。");
        return;
    }

    document.querySelectorAll(".screen").forEach(item => {
        item.classList.add("hidden");
    });

    screen.classList.remove("hidden");
}

function makeElement(tag, className = "", text = "") {
    const el = document.createElement(tag);

    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;

    return el;
}

function makeButton(text, className, callback) {
    const button = makeElement("button", className, text);

    button.type = "button";
    button.addEventListener("click", callback);

    return button;
}

function isAdmin() {
    return Boolean(currentAdmin && currentAdmin.uid === ADMIN_UID);
}

function normalizeAnswer(value) {
    return String(value ?? "")
        .normalize("NFKC")
        .trim()
        .replace(/\s+/g, "")
        .toLocaleLowerCase("ja");
}

function getPuzzleSteps() {
    if (!currentStory) return [];

    return currentStory.steps
        .map((step, index) => ({ step, index }))
        .filter(item => item.step.type === "puzzle");
}

function getAcceptedAnswers(puzzle) {
    if (Array.isArray(puzzle.answers)) {
        return puzzle.answers.filter(v => String(v).trim() !== "");
    }

    if (Array.isArray(puzzle.answer)) {
        return puzzle.answer.filter(v => String(v).trim() !== "");
    }

    return puzzle.answer ? [puzzle.answer] : [];
}

function replaceAnswerReferences(text) {
    return String(text ?? "").replace(
        /\{\{\s*答え(\d+)\s*\}\}/g,
        (match, number) => {
            const puzzleItem = getPuzzleSteps()[Number(number) - 1];

            if (!puzzleItem) {
                return "（参照する問題がありません）";
            }

            const answer = puzzleAnswers[puzzleItem.index];

            return answer
                ? String(answer)
                : "（まだ回答されていません）";
        }
    );
}

function getStoryId(story) {
    return story.id || story.title;
}

// =====================================
// セーブデータ
// =====================================
function getAllSaves() {
    try {
        const value = JSON.parse(
            localStorage.getItem(SAVE_KEY) || "{}"
        );

        return value &&
            typeof value === "object" &&
            !Array.isArray(value)
            ? value
            : {};

    } catch (error) {
        console.error("セーブデータ読み込みエラー:", error);
        return {};
    }
}

function saveProgress() {
    if (!currentStory) return;

    const saves = getAllSaves();

    saves[getStoryId(currentStory)] = {
        stepIndex,
        contentIndex,
        hintCount,
        furthestStepIndex,
        puzzleAnswers,
        solvedPuzzles,
        hintSteps
    };

    try {
        localStorage.setItem(
            SAVE_KEY,
            JSON.stringify(saves)
        );
    } catch (error) {
        console.error("セーブエラー:", error);
    }
}

function loadProgress(story) {
    const data = getAllSaves()[getStoryId(story)];

    if (!data || !Number.isInteger(data.stepIndex)) {
        return null;
    }

    if (
        data.stepIndex < 0 ||
        data.stepIndex >= story.steps.length
    ) {
        return null;
    }

    return {
        stepIndex: data.stepIndex,

        contentIndex: Number.isInteger(data.contentIndex)
            ? data.contentIndex
            : 0,

        hintCount: Number(data.hintCount) || 0,

        furthestStepIndex: Math.max(
            data.stepIndex,
            Number(data.furthestStepIndex) || data.stepIndex
        ),

        puzzleAnswers:
            data.puzzleAnswers &&
            typeof data.puzzleAnswers === "object"
                ? data.puzzleAnswers
                : {},

        solvedPuzzles:
            data.solvedPuzzles &&
            typeof data.solvedPuzzles === "object"
                ? data.solvedPuzzles
                : (
                    data.currentPuzzleSolved &&
                    story.steps[data.stepIndex]?.type === "puzzle"
                        ? { [data.stepIndex]: true }
                        : {}
                ),

        hintSteps:
            data.hintSteps &&
            typeof data.hintSteps === "object"
                ? data.hintSteps
                : {}
    };
}

function deleteSave(story) {
    const saves = getAllSaves();

    delete saves[getStoryId(story)];

    localStorage.setItem(
        SAVE_KEY,
        JSON.stringify(saves)
    );
}

// =====================================
// Firebase認証
// =====================================
$("#admin-login-open").addEventListener("click", () => {
    $("#admin-email").value = "";
    $("#admin-password").value = "";
    $("#admin-login-error").textContent = "";

    showScreen(adminLoginScreen);
});

$("#admin-login-back").addEventListener("click", () => {
    showScreen(menuScreen);
});

$("#admin-login-button").addEventListener("click", async () => {
    const email = $("#admin-email").value.trim();
    const password = $("#admin-password").value;
    const error = $("#admin-login-error");
    const button = $("#admin-login-button");

    error.textContent = "";

    if (!email || !password) {
        error.textContent =
            "メールアドレスとパスワードを入力してください。";
        return;
    }

    button.disabled = true;
    button.textContent = "ログイン中...";

    try {
        const result = await signInWithEmailAndPassword(
            auth,
            email,
            password
        );

        if (result.user.uid !== ADMIN_UID) {
            await signOut(auth);

            error.textContent =
                "管理者として登録されていないアカウントです。";

            return;
        }

        currentAdmin = result.user;

        $("#admin-password").value = "";

        await loadAdminStories();

        showScreen(adminScreen);

    } catch (err) {
        console.error(err);

        error.textContent =
            "ログインに失敗しました。入力内容を確認してください。";

    } finally {
        button.disabled = false;
        button.textContent = "ログイン";
    }
});

$("#admin-password").addEventListener("keydown", event => {
    if (event.key === "Enter") {
        $("#admin-login-button").click();
    }
});

onAuthStateChanged(auth, async user => {
    if (user?.uid === ADMIN_UID) {
        currentAdmin = user;
    } else {
        currentAdmin = null;

        if (user) {
            try {
                await signOut(auth);
            } catch (error) {
                console.error(error);
            }
        }
    }
});

$("#admin-logout-button").addEventListener("click", async () => {
    if (!confirm("ログアウトしますか？")) return;

    try {
        await signOut(auth);

        currentAdmin = null;

        showScreen(menuScreen);

    } catch (error) {
        console.error(error);
        alert("ログアウトに失敗しました。");
    }
});

$("#admin-menu-button").addEventListener("click", () => {
    displayStories();
    showScreen(menuScreen);
});

$("#admin-create-button").addEventListener("click", () => {
    if (isAdmin()) {
        openEditor(null);
    }
});

// =====================================
// 管理者の作品一覧・削除
// =====================================
function createAdminStoryList() {
    let container = $("#admin-story-list");

    if (container) return container;

    container = makeElement("div", "admin-story-list");
    container.id = "admin-story-list";

    $("#admin-create-button").insertAdjacentElement(
        "afterend",
        container
    );

    return container;
}

async function loadAdminStories() {
    if (!isAdmin()) return;

    const container = createAdminStoryList();

    container.innerHTML = "<p>作品を読み込み中...</p>";

    try {
        const snapshot = await getDocs(
            collection(db, "stories")
        );

        container.innerHTML = "";

        if (snapshot.empty) {
            container.appendChild(
                makeElement("p", "", "まだ作品がありません。")
            );

            return;
        }

        snapshot.forEach(item => {
            const data = item.data();

            const card = makeElement("div", "story-card");

            card.appendChild(
                makeElement("h3", "", data.title || "タイトルなし")
            );

            card.appendChild(
                makeElement("p", "", data.description || "説明なし")
            );

            card.appendChild(
                makeElement(
                    "p",
                    "",
                    "公開設定：" + (data.status || "下書き")
                )
            );

            card.appendChild(
                makeButton(
                    "編集",
                    "main-button",
                    () => openEditor({
                        id: item.id,
                        ...data
                    })
                )
            );

            card.appendChild(
                makeButton(
                    "削除",
                    "sub-button",
                    () => removeStory(item.id, data.title)
                )
            );

            container.appendChild(card);
        });

    } catch (error) {
        console.error(error);

        container.textContent =
            "作品を読み込めませんでした。Firebaseのルールを確認してください。";
    }
}

async function removeStory(id, title) {
    if (
        !isAdmin() ||
        !confirm(
            `「${title || "この作品"}」を削除しますか？\nこの操作は取り消せません。`
        )
    ) {
        return;
    }

    try {
        await deleteDoc(doc(db, "stories", id));

        alert("作品を削除しました。");

        await loadAdminStories();
        await loadPublishedStories();

    } catch (error) {
        console.error(error);
        alert("削除できませんでした。");
    }
}

// =====================================
// 作品編集画面
// =====================================
function openEditor(story) {
    if (!isAdmin()) return;

    editingStoryId = story?.id || null;

    $("#editor-title").value = story?.title || "";
    $("#editor-description").value = story?.description || "";
    $("#editor-status").value = story?.status || "下書き";

    const navigationCheckbox = $("#editor-question-navigation");

    if (navigationCheckbox) {
        navigationCheckbox.checked =
            story?.enableQuestionNavigation !== false;
    }

    $("#editor-message").textContent = "";
    $("#editor-steps").innerHTML = "";

    if (Array.isArray(story?.steps)) {
        story.steps.forEach(step => {
            addEditorStep(step.type, step);
        });
    }

    const heading = editorScreen.querySelector("h2");

    if (heading) {
        heading.textContent = story
            ? "EDIT STORY"
            : "STORY EDITOR";
    }

    showScreen(editorScreen);
}

$("#add-scene-button").addEventListener("click", () => {
    addEditorStep("scene");
});

$("#add-puzzle-button").addEventListener("click", () => {
    addEditorStep("puzzle");
});

function addEditorStep(type, existingData = null) {
    const container = $("#editor-steps");

    const card = makeElement("div", "editor-step");

    card.dataset.type = type;

    const heading = makeElement(
        "h3",
        "",
        type === "scene" ? "ストーリー" : "謎解き"
    );

    card.appendChild(heading);

    const label = text => {
        card.appendChild(makeElement("label", "", text));
    };

    const input = (className, placeholder, value = "") => {
        const el = makeElement("input");

        el.type = "text";
        el.className = className;
        el.placeholder = placeholder;
        el.value = value || "";

        card.appendChild(el);

        return el;
    };

    const textarea = (className, placeholder, value = "") => {
        const el = makeElement("textarea");

        el.className = className;
        el.placeholder = placeholder;
        el.value = value || "";

        card.appendChild(el);

        return el;
    };

    const select = (className, options, selected) => {
        const el = makeElement("select");

        el.className = className;

        options.forEach(([value, text]) => {
            const option = makeElement("option", "", text);

            option.value = value;
            option.selected = value === selected;

            el.appendChild(option);
        });

        card.appendChild(el);

        return el;
    };

    if (type === "scene") {
        const scene = existingData?.scene || {};

        label("場面タイトル");

        input(
            "step-title",
            "例：不思議な部屋",
            scene.title
        );

        label("背景テーマ");

        select(
            "step-theme",
            [
                ["normal", "通常"],
                ["horror", "ホラー"],
                ["happy", "ハッピー"],
                ["mystery", "ミステリー"]
            ],
            scene.theme || "normal"
        );

        label("文章形式");

        select(
            "step-mode",
            [
                ["page", "ページ形式"],
                ["dialogue", "会話形式"]
            ],
            scene.mode || "page"
        );

        label("背景画像URL");

        input(
            "step-background",
            "画像のURL（任意）",
            scene.backgroundImage
        );

        const contents = scene.contents || [];

        label("話し手（会話形式の場合・全行共通）");

        input(
            "step-speaker",
            "例：主人公",
            contents[0]?.speaker || ""
        );

        label("ストーリー本文（改行で次の文章）");

        textarea(
            "step-contents",
            "文章を入力してください。\n改行すると次の文章に分かれます。",
            contents.map(item => item.text).join("\n")
        );

    } else {
        const puzzle = existingData?.puzzle || {};

        label("問題タイトル");

        input(
            "step-title",
            "例：最初の謎",
            puzzle.title
        );

        label("問題文");

        textarea(
            "step-description",
            "問題文を入力してください",
            puzzle.description
        );

        label("正解（複数ある場合は1行に1つ）");

        const accepted = Array.isArray(puzzle.answers)
            ? puzzle.answers
            : (
                Array.isArray(puzzle.answer)
                    ? puzzle.answer
                    : (puzzle.answer ? [puzzle.answer] : [])
            );

        textarea(
            "step-answers",
            "例：りんご\nリンゴ\n林檎",
            accepted.join("\n")
        );

        label("ヒント");

        textarea(
            "step-hint",
            "ヒントを入力してください",
            puzzle.hint
        );

        label("問題画像URL");

        input(
            "step-image",
            "画像のURL（任意）",
            puzzle.image
        );
    }

    const controls = makeElement("div", "editor-controls");

    controls.appendChild(
        makeButton("↑ 上へ", "sub-button", () => {
            const previous = card.previousElementSibling;

            if (previous) {
                container.insertBefore(card, previous);
            }
        })
    );

    controls.appendChild(
        makeButton("↓ 下へ", "sub-button", () => {
            const next = card.nextElementSibling;

            if (next) {
                container.insertBefore(next, card);
            }
        })
    );

    controls.appendChild(
        makeButton("この項目を削除", "sub-button", () => {
            card.remove();
        })
    );

    card.appendChild(controls);

    container.appendChild(card);
}

function collectEditorSteps() {
    const cards = [
        ...document.querySelectorAll("#editor-steps .editor-step")
    ];

    const steps = [];

    for (const card of cards) {
        const title =
            card.querySelector(".step-title")?.value.trim() || "";

        if (card.dataset.type === "scene") {
            const text =
                card.querySelector(".step-contents").value.trim();

            const mode =
                card.querySelector(".step-mode").value;

            const speaker =
                card.querySelector(".step-speaker").value.trim();

            if (!title || !text) {
                throw new Error(
                    "ストーリーのタイトルと本文を入力してください。"
                );
            }

            const contents = text
                .split("\n")
                .map(line => line.trim())
                .filter(Boolean)
                .map(line =>
                    mode === "dialogue"
                        ? {
                            speaker: speaker || "？？？",
                            text: line
                        }
                        : { text: line }
                );

            steps.push({
                type: "scene",

                scene: {
                    title,
                    theme: card.querySelector(".step-theme").value,
                    backgroundImage:
                        card.querySelector(".step-background").value.trim(),
                    mode,
                    contents
                }
            });

        } else {
            const description =
                card.querySelector(".step-description").value.trim();

            const answers = card
                .querySelector(".step-answers")
                .value
                .split("\n")
                .map(value => value.trim())
                .filter(Boolean);

            const hint =
                card.querySelector(".step-hint").value.trim();

            const image =
                card.querySelector(".step-image").value.trim();

            if (!title || !description || !answers.length || !hint) {
                throw new Error(
                    "謎解きのタイトル・問題文・正解（1つ以上）・ヒントを入力してください。"
                );
            }

            steps.push({
                type: "puzzle",

                puzzle: {
                    title,
                    description,
                    answers,
                    hint,
                    image
                }
            });
        }
    }

    if (!steps.length) {
        throw new Error(
            "ストーリーか謎解きを1つ以上追加してください。"
        );
    }

    return steps;
}

$("#editor-save-button").addEventListener(
    "click",
    saveEditorStory
);

async function saveEditorStory() {
    if (!isAdmin()) return;

    const message = $("#editor-message");
    const button = $("#editor-save-button");

    const title = $("#editor-title").value.trim();
    const description = $("#editor-description").value.trim();
    const status = $("#editor-status").value;

    if (!title) {
        message.textContent = "作品タイトルを入力してください。";
        return;
    }

    let steps;

    try {
        steps = collectEditorSteps();
    } catch (error) {
        message.textContent = error.message;
        return;
    }

    const navigationCheckbox = $("#editor-question-navigation");

    const data = {
        title,
        description,
        status,

        enableQuestionNavigation:
            navigationCheckbox?.checked ?? true,

        steps,
        updatedAt: Date.now()
    };

    button.disabled = true;
    button.textContent = "保存中...";

    try {
        if (editingStoryId) {
            await updateDoc(
                doc(db, "stories", editingStoryId),
                data
            );
        } else {
            data.createdAt = Date.now();

            await addDoc(
                collection(db, "stories"),
                data
            );
        }

        await loadPublishedStories();
        await loadAdminStories();

        alert("作品を保存しました！");

        showScreen(adminScreen);

    } catch (error) {
        console.error(error);

        message.textContent =
            "保存できませんでした。Firebaseの設定を確認してください。";

    } finally {
        button.disabled = false;
        button.textContent = "作品を保存";
    }
}

$("#editor-back-button").addEventListener("click", () => {
    showScreen(adminScreen);
});

// =====================================
// 公開作品一覧
// =====================================
async function loadPublishedStories() {
    try {
        const q = query(
            collection(db, "stories"),
            where("status", "==", "公開中")
        );

        const snapshot = await getDocs(q);

        stories = [
            ...demoStories,
            ...snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }))
        ];

        displayStories();

    } catch (error) {
        console.error("公開作品読み込みエラー:", error);

        stories = [...demoStories];

        displayStories();
    }
}

function displayStories() {
    storyList.innerHTML = "";

    const published = stories.filter(
        story => story.status === "公開中"
    );

    const continueButton = $("#continue-button");

    const saves = getAllSaves();

    const resumable = published.find(
        story => saves[getStoryId(story)]
    );

    continueButton.hidden = !resumable;

    continueButton.onclick = () => {
        if (resumable) {
            continueStory(resumable);
        }
    };

    if (!published.length) {
        storyList.appendChild(
            makeElement(
                "p",
                "empty-message",
                "まだ公開されている作品はありません。"
            )
        );

        return;
    }

    published.forEach(story => {
        const card = makeElement("div", "story-card");

        card.appendChild(
            makeElement("h3", "", story.title || "タイトルなし")
        );

        card.appendChild(
            makeElement("p", "", story.description || "")
        );

        card.appendChild(
            makeElement("p", "", story.status)
        );

        card.addEventListener("click", () => {
            selectStory(story);
        });

        storyList.appendChild(card);
    });
}

function selectStory(story) {
    const data = loadProgress(story);

    if (!data) {
        startStory(story);
        return;
    }

    const resume = confirm(
        "この作品には中断データがあります。\n\nOK：続きから\nキャンセル：最初から"
    );

    if (resume) {
        continueStory(story);

    } else if (
        confirm(
            "最初から始めますか？\n以前の中断データは削除されます。"
        )
    ) {
        startStory(story);
    }
}

// =====================================
// ゲーム開始・再開
// =====================================
function resetGameState() {
    stepIndex = 0;
    contentIndex = 0;
    hintCount = 0;
    furthestStepIndex = 0;

    puzzleAnswers = {};
    solvedPuzzles = {};
    hintSteps = {};
}

function startStory(story) {
    deleteSave(story);

    currentStory = story;

    resetGameState();

    changeTheme("normal");

    showCurrentStep();
}

function continueStory(story) {
    const data = loadProgress(story);

    if (!data) {
        return startStory(story);
    }

    currentStory = story;

    stepIndex = data.stepIndex;
    contentIndex = data.contentIndex;
    hintCount = data.hintCount;
    furthestStepIndex = data.furthestStepIndex;

    puzzleAnswers = data.puzzleAnswers;
    solvedPuzzles = data.solvedPuzzles;
    hintSteps = data.hintSteps;

    showCurrentStep();
}

function showCurrentStep() {
    if (!currentStory) return;

    if (stepIndex >= currentStory.steps.length) {
        showClearScreen();
        return;
    }

    furthestStepIndex = Math.max(
        furthestStepIndex,
        stepIndex
    );

    const step = currentStory.steps[stepIndex];

    if (step.type === "scene") {
        displayScene(step.scene);

        showScreen(storyScreen);

        pausedScreen = storyScreen;

    } else if (step.type === "puzzle") {
        showPuzzle(step.puzzle);
    }

    updateQuestionLists();

    saveProgress();
}

// =====================================
// ストーリー表示
// =====================================
function displayScene(scene) {
    changeTheme(
        scene.theme,
        scene.backgroundImage
    );

    displayStoryContent(scene);
}

function displayStoryContent(scene) {
    const content =
        scene.contents?.[contentIndex] || { text: "" };

    $("#scene-title").textContent =
        scene.title || "ストーリー";

    const total = currentStory.steps
        .filter(step => step.type === "scene")
        .reduce(
            (sum, step) =>
                sum + (step.scene.contents?.length || 0),
            0
        );

    let before = 0;

    currentStory.steps
        .slice(0, stepIndex)
        .forEach(step => {
            if (step.type === "scene") {
                before += step.scene.contents?.length || 0;
            }
        });

    $("#story-progress").textContent =
        `${before + contentIndex + 1} / ${total}`;

    $("#story-speaker").textContent =
        scene.mode === "dialogue"
            ? (content.speaker || "")
            : "";

    $("#story-text").textContent =
        content.text || "";

    $("#story-next-button").textContent =
        contentIndex < (scene.contents?.length || 1) - 1
            ? "次へ"
            : "次の場面へ";
}

$("#story-next-button").addEventListener("click", () => {
    if (!currentStory) return;

    const step = currentStory.steps[stepIndex];

    if (!step || step.type !== "scene") return;

    contentIndex++;

    if (contentIndex < step.scene.contents.length) {
        displayStoryContent(step.scene);

        saveProgress();

        return;
    }

    stepIndex++;
    contentIndex = 0;

    showCurrentStep();
});

// =====================================
// 謎解き表示・複数解答
// =====================================
function showPuzzle(puzzle) {
    $("#puzzle-title").textContent =
        puzzle.title || "謎解き";

    $("#puzzle-description").textContent =
        replaceAnswerReferences(puzzle.description);

    const imageArea = $("#puzzle-image-area");

    imageArea.innerHTML = "";

    if (puzzle.image) {
        const image = makeElement("img");

        image.src = puzzle.image;
        image.alt = "問題画像";

        imageArea.appendChild(image);
    }

    const input = $("#puzzle-answer");

    input.value = puzzleAnswers[stepIndex] || "";
    input.disabled = false;

    $("#puzzle-feedback").textContent =
        solvedPuzzles[stepIndex]
            ? "正解済みです。答えを変更して再判定できます。"
            : "";

    $("#puzzle-submit-button").hidden = false;

    $("#puzzle-submit-button").textContent =
        solvedPuzzles[stepIndex]
            ? "回答を更新"
            : "解答する";

    $("#hint-content").textContent =
        hintSteps[stepIndex]
            ? "ヒント：" + replaceAnswerReferences(puzzle.hint)
            : "";

    $("#hint-button").disabled = false;

    $("#puzzle-next-button").hidden =
        !solvedPuzzles[stepIndex];

    $("#puzzle-next-button").textContent = "次へ";

    showScreen(puzzleScreen);

    pausedScreen = puzzleScreen;

    updateQuestionLists();
    updatePuzzleNavigation();
}

$("#puzzle-submit-button").addEventListener("click", () => {
    if (!currentStory) return;

    const step = currentStory.steps[stepIndex];

    if (!step || step.type !== "puzzle") return;

    const answer = $("#puzzle-answer").value.trim();

    const feedback = $("#puzzle-feedback");

    if (!answer) {
        feedback.textContent = "答えを入力してください。";
        return;
    }

    puzzleAnswers[stepIndex] = answer;

    const normalized = normalizeAnswer(answer);

    const accepted = getAcceptedAnswers(
        step.puzzle
    ).map(normalizeAnswer);

    if (accepted.includes(normalized)) {
        solvedPuzzles[stepIndex] = true;

        feedback.textContent =
            "正解！謎が解けた！";

        $("#puzzle-next-button").hidden = false;

        $("#puzzle-submit-button").textContent =
            "回答を更新";

    } else {
        solvedPuzzles[stepIndex] = false;

        feedback.textContent =
            "残念。不正解です。もう一度考えてみよう！";

        $("#puzzle-next-button").hidden = true;
    }

    saveProgress();

    updateQuestionLists();
    updatePuzzleNavigation();
});

$("#puzzle-answer").addEventListener("keydown", event => {
    if (event.key === "Enter") {
        $("#puzzle-submit-button").click();
    }
});

$("#puzzle-next-button").addEventListener("click", () => {
    if (!currentStory || !solvedPuzzles[stepIndex]) {
        return;
    }

    stepIndex++;
    contentIndex = 0;

    showCurrentStep();
});

// =====================================
// 問題間移動
// =====================================
function navigateToPuzzle(targetStepIndex) {
    if (
        !currentStory ||
        !currentStory.enableQuestionNavigation
    ) {
        return;
    }

    if (targetStepIndex > furthestStepIndex) return;

    const target = currentStory.steps[targetStepIndex];

    if (!target || target.type !== "puzzle") return;

    stepIndex = targetStepIndex;
    contentIndex = 0;

    showCurrentStep();
}

function updatePuzzleNavigation() {
    const previousButton = $("#previous-question-button");
    const nextButton = $("#next-question-button");

    // HTMLにボタンがない場合でもエラーで停止しない
    if (!previousButton || !nextButton) {
        return;
    }

    const puzzles = getPuzzleSteps();

    const reached = puzzles.filter(
        item => item.index <= furthestStepIndex
    );

    const currentPosition = reached.findIndex(
        item => item.index === stepIndex
    );

    const previous =
        currentPosition > 0
            ? reached[currentPosition - 1]
            : null;

    const next =
        currentPosition >= 0 &&
        currentPosition < reached.length - 1
            ? reached[currentPosition + 1]
            : null;

    previousButton.disabled = !previous;
    nextButton.disabled = !next;

    const enabled =
        currentStory?.enableQuestionNavigation !== false;

    previousButton.hidden = !enabled;
    nextButton.hidden = !enabled;
}

// ボタンが存在する場合だけイベントを登録
const previousQuestionButton =
    $("#previous-question-button");

const nextQuestionButton =
    $("#next-question-button");

if (previousQuestionButton) {
    previousQuestionButton.addEventListener("click", () => {
        const puzzles = getPuzzleSteps().filter(
            item => item.index <= furthestStepIndex
        );

        const position = puzzles.findIndex(
            item => item.index === stepIndex
        );

        if (position > 0) {
            navigateToPuzzle(
                puzzles[position - 1].index
            );
        }
    });
}

if (nextQuestionButton) {
    nextQuestionButton.addEventListener("click", () => {
        const puzzles = getPuzzleSteps().filter(
            item => item.index <= furthestStepIndex
        );

        const position = puzzles.findIndex(
            item => item.index === stepIndex
        );

        if (
            position >= 0 &&
            position < puzzles.length - 1
        ) {
            navigateToPuzzle(
                puzzles[position + 1].index
            );
        }
    });
}

// =====================================
// 問題一覧
// =====================================
function updateQuestionLists() {
    if (!currentStory) return;

    document.querySelectorAll(
        ".question-list-toggle"
    ).forEach(button => {
        button.hidden =
            currentStory.enableQuestionNavigation === false;
    });

    document.querySelectorAll(
        ".question-list-items"
    ).forEach(container => {
        container.innerHTML = "";

        getPuzzleSteps().forEach((item, index) => {
            const reached =
                item.index <= furthestStepIndex;

            const solved =
                Boolean(solvedPuzzles[item.index]);

            const isCurrent =
                item.index === stepIndex;

            const button = makeButton(
                `第${index + 1}問　${item.step.puzzle.title || "タイトルなし"}　` +
                (
                    isCurrent
                        ? "（現在）"
                        : solved
                            ? "（回答済み）"
                            : reached
                                ? "（到達済み）"
                                : "（未到達）"
                ),

                `question-list-item ${reached ? "" : "locked"} ${isCurrent ? "current" : ""}`,

                () => {
                    if (!reached) return;

                    navigateToPuzzle(item.index);

                    closeQuestionLists();
                }
            );

            button.disabled = !reached;

            container.appendChild(button);
        });
    });

    updatePuzzleNavigation();
}

function closeQuestionLists() {
    document.querySelectorAll(
        ".question-list-panel"
    ).forEach(panel => {
        panel.classList.add("hidden");
    });
}

document.querySelectorAll(
    ".question-list-toggle"
).forEach(button => {
    button.addEventListener("click", () => {
        const panel = button.nextElementSibling;

        if (!panel) return;

        panel.classList.toggle("hidden");

        if (!panel.classList.contains("hidden")) {
            updateQuestionLists();
        }
    });
});

document.querySelectorAll(
    ".question-list-close"
).forEach(button => {
    button.addEventListener("click", closeQuestionLists);
});

// =====================================
// ヒント
// =====================================
$("#hint-button").addEventListener("click", () => {
    if (!currentStory) return;

    const step = currentStory.steps[stepIndex];

    if (!step || step.type !== "puzzle") return;

    hintCount++;

    hintSteps[stepIndex] =
        (Number(hintSteps[stepIndex]) || 0) + 1;

    $("#hint-content").textContent =
        "ヒント：" + replaceAnswerReferences(step.puzzle.hint);

    saveProgress();
});

// =====================================
// クリア画面
// =====================================
function showClearScreen() {
    $("#clear-story-title").textContent =
        currentStory.title;

    $("#clear-hint-count").textContent =
        `${hintCount} 回`;

    deleteSave(currentStory);

    changeTheme("happy");

    showScreen(clearScreen);
}

$("#clear-menu-button").addEventListener(
    "click",
    returnToMenu
);

// =====================================
// 中断・再開・やり直し
// =====================================
function pauseGame() {
    if (!storyScreen.classList.contains("hidden")) {
        pausedScreen = storyScreen;

    } else if (!puzzleScreen.classList.contains("hidden")) {
        pausedScreen = puzzleScreen;

    } else {
        return;
    }

    saveProgress();

    showScreen(pauseScreen);
}

$("#pause-button").addEventListener("click", pauseGame);

$("#puzzle-pause-button").addEventListener(
    "click",
    pauseGame
);

$("#resume-button").addEventListener("click", () => {
    if (pausedScreen) {
        showScreen(pausedScreen);
    }
});

$("#restart-button").addEventListener("click", () => {
    if (
        confirm("最初からやり直しますか？") &&
        currentStory
    ) {
        startStory(currentStory);
    }
});

function returnToMenu() {
    saveProgress();

    currentStory = null;

    resetGameState();

    document.body.classList.remove(
        "theme-horror",
        "theme-happy",
        "theme-mystery",
        "theme-normal"
    );

    document.body.style.backgroundImage = "";

    closeQuestionLists();

    displayStories();

    showScreen(menuScreen);
}

$("#return-menu-button").addEventListener(
    "click",
    returnToMenu
);

// =====================================
// 背景テーマ
// =====================================
function changeTheme(theme, backgroundImage = "") {
    document.body.classList.remove(
        "theme-horror",
        "theme-happy",
        "theme-mystery",
        "theme-normal"
    );

    const allowed = [
        "horror",
        "happy",
        "mystery",
        "normal"
    ];

    document.body.classList.add(
        "theme-" +
        (allowed.includes(theme) ? theme : "normal")
    );

    document.body.style.backgroundImage =
        backgroundImage
            ? `url("${backgroundImage}")`
            : "";
}

window.addEventListener("pagehide", saveProgress);

// =====================================
// 初期化
// =====================================
stories = [...demoStories];

displayStories();

showScreen(menuScreen);

loadPublishedStories();
