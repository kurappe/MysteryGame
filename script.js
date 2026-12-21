
import { auth, db } from "./firebase.js";

import {
    signInWithEmailAndPassword,
    signOut,
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";

import {
    collection,
    addDoc,
    getDocs,
    doc,
    updateDoc,
    deleteDoc,
    query,
    where
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

// =====================================
// 基本設定
// =====================================

const ADMIN_UID = "0hQ2UciM51gfR2b43B9hr0vIhKH2";
const SAVE_KEY = "mysteryGameSaves";

let currentAdmin = null;
let currentStory = null;
let currentStoryDocumentId = null;

let stepIndex = 0;
let contentIndex = 0;
let pausedScreen = null;

let hintCount = 0;
let currentPuzzleSolved = false;

let stories = [];
let editingStoryId = null;

// =====================================
// 画面
// =====================================

const storyList = document.querySelector("#story-list");

const menuScreen = document.querySelector("#menu-screen");
const storyScreen = document.querySelector("#story-screen");
const puzzleScreen = document.querySelector("#puzzle-screen");
const pauseScreen = document.querySelector("#pause-screen");
const clearScreen = document.querySelector("#clear-screen");

const adminLoginScreen =
    document.querySelector("#admin-login-screen");

const adminScreen =
    document.querySelector("#admin-screen");

const editorScreen =
    document.querySelector("#editor-screen");

// デモ作品は使用しない
const demoStories = [];

// =====================================
// 共通関数
// =====================================

function showScreen(screen) {
    document.querySelectorAll(".screen").forEach(element => {
        element.classList.add("hidden");
    });

    screen.classList.remove("hidden");
}

function makeElement(tag, className, textContent) {
    const element = document.createElement(tag);

    if (className) {
        element.className = className;
    }

    if (textContent !== undefined) {
        element.textContent = textContent;
    }

    return element;
}

function makeButton(text, className, callback) {
    const button = makeElement("button", className, text);

    button.type = "button";
    button.addEventListener("click", callback);

    return button;
}

// =====================================
// Firebase認証
// =====================================

document
    .querySelector("#admin-login-open")
    .addEventListener("click", () => {

        document.querySelector("#admin-email").value = "";
        document.querySelector("#admin-password").value = "";
        document.querySelector("#admin-login-error").textContent = "";

        showScreen(adminLoginScreen);
    });

document
    .querySelector("#admin-login-back")
    .addEventListener("click", () => {
        showScreen(menuScreen);
    });

document
    .querySelector("#admin-login-button")
    .addEventListener("click", async () => {

        const email =
            document.querySelector("#admin-email").value.trim();

        const password =
            document.querySelector("#admin-password").value;

        const errorMessage =
            document.querySelector("#admin-login-error");

        const button =
            document.querySelector("#admin-login-button");

        errorMessage.textContent = "";

        if (!email || !password) {
            errorMessage.textContent =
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

                errorMessage.textContent =
                    "管理者として登録されていないアカウントです。";

                return;
            }

            currentAdmin = result.user;

            document.querySelector("#admin-password").value = "";

            await loadAdminStories();

            showScreen(adminScreen);

        } catch (error) {
            console.error("ログインエラー:", error);

            errorMessage.textContent =
                "ログインに失敗しました。入力内容を確認してください。";

        } finally {
            button.disabled = false;
            button.textContent = "ログイン";
        }
    });

document
    .querySelector("#admin-password")
    .addEventListener("keydown", event => {
        if (event.key === "Enter") {
            document.querySelector("#admin-login-button").click();
        }
    });

onAuthStateChanged(auth, async user => {
    if (user && user.uid === ADMIN_UID) {
        currentAdmin = user;
        console.log("管理者として認証されています。");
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

// =====================================
// 管理者メニュー
// =====================================

document
    .querySelector("#admin-logout-button")
    .addEventListener("click", async () => {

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

document
    .querySelector("#admin-menu-button")
    .addEventListener("click", () => {
        displayStories();
        showScreen(menuScreen);
    });

document
    .querySelector("#admin-create-button")
    .addEventListener("click", () => {

        if (!isAdmin()) return;

        openEditor(null);
    });

function isAdmin() {
    return currentAdmin !== null &&
        currentAdmin.uid === ADMIN_UID;
}

// =====================================
// 管理者の作品一覧
// =====================================

function createAdminStoryList() {
    let container = document.querySelector("#admin-story-list");

    if (container) return container;

    container = makeElement("div", "admin-story-list");
    container.id = "admin-story-list";

    const createButton =
        document.querySelector("#admin-create-button");

    createButton.insertAdjacentElement("afterend", container);

    return container;
}

async function loadAdminStories() {
    if (!isAdmin()) return;

    const container = createAdminStoryList();

    container.innerHTML = "";
    container.appendChild(
        makeElement("p", "", "作品を読み込み中...")
    );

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

        snapshot.forEach(documentSnapshot => {
            const data = documentSnapshot.data();

            const card = makeElement("div", "story-card");

            card.appendChild(
                makeElement("h3", "", data.title || "タイトルなし")
            );

            card.appendChild(
                makeElement(
                    "p",
                    "",
                    data.description || "説明なし"
                )
            );

            card.appendChild(
                makeElement(
                    "p",
                    "",
                    "公開設定：" + (data.status || "下書き")
                )
            );

            card.appendChild(
                makeButton("編集", "main-button", () => {
                    openEditor({
                        id: documentSnapshot.id,
                        ...data
                    });
                })
            );

            card.appendChild(
                makeButton("削除", "sub-button", async () => {
                    await removeStory(documentSnapshot.id, data.title);
                })
            );

            container.appendChild(card);
        });

    } catch (error) {
        console.error("管理者作品一覧エラー:", error);

        container.innerHTML = "";

        container.appendChild(
            makeElement(
                "p",
                "",
                "作品を読み込めませんでした。Firebaseのルールを確認してください。"
            )
        );
    }
}

// =====================================
// 作品削除
// =====================================

async function removeStory(id, title) {
    if (!isAdmin()) return;

    if (!confirm(
        `「${title || "この作品"}」を削除しますか？\nこの操作は取り消せません。`
    )) {
        return;
    }

    try {
        await deleteDoc(doc(db, "stories", id));

        alert("作品を削除しました。");

        await loadAdminStories();
        await loadPublishedStories();

    } catch (error) {
        console.error("作品削除エラー:", error);
        alert("削除できませんでした。");
    }
}

// =====================================
// 作品編集
// =====================================

function openEditor(story) {
    if (!isAdmin()) return;

    editingStoryId = story ? story.id : null;

    document.querySelector("#editor-title").value =
        story?.title || "";

    document.querySelector("#editor-description").value =
        story?.description || "";

    document.querySelector("#editor-status").value =
        story?.status || "下書き";

    document.querySelector("#editor-message").textContent = "";

    const container =
        document.querySelector("#editor-steps");

    container.innerHTML = "";

    if (story && Array.isArray(story.steps)) {
        story.steps.forEach(step => {
            addEditorStep(step.type, step);
        });
    }

    const heading = editorScreen.querySelector("h2");

    if (heading) {
        heading.textContent = story ? "EDIT STORY" : "STORY EDITOR";
    }

    showScreen(editorScreen);
}

// =====================================
// ストーリー追加ボタン
// =====================================

document
    .querySelector("#add-scene-button")
    .addEventListener("click", () => {
        addEditorStep("scene");
    });

// =====================================
// 謎解き追加ボタン
// =====================================

document
    .querySelector("#add-puzzle-button")
    .addEventListener("click", () => {
        addEditorStep("puzzle");
    });

// =====================================
// 編集項目作成
// =====================================

function addEditorStep(type, existingData = null) {
    const container =
        document.querySelector("#editor-steps");

    const card = makeElement("div", "editor-step");

    card.dataset.type = type;

    const heading = makeElement(
        "h3",
        "",
        type === "scene" ? "ストーリー" : "謎解き"
    );

    card.appendChild(heading);

    function addLabel(text) {
        card.appendChild(makeElement("label", "", text));
    }

    function addInput(className, placeholder, value = "") {
        const input = makeElement("input");

        input.type = "text";
        input.className = className;
        input.placeholder = placeholder;
        input.value = value || "";

        card.appendChild(input);

        return input;
    }

    function addTextarea(className, placeholder, value = "") {
        const textarea = makeElement("textarea");

        textarea.className = className;
        textarea.placeholder = placeholder;
        textarea.value = value || "";

        card.appendChild(textarea);

        return textarea;
    }

    function addSelect(className, options, selected) {
        const select = makeElement("select");

        select.className = className;

        options.forEach(([value, text]) => {
            const option = makeElement("option", "", text);

            option.value = value;
            option.selected = value === selected;

            select.appendChild(option);
        });

        card.appendChild(select);

        return select;
    }

    if (type === "scene") {
        const scene = existingData?.scene || {};

        addLabel("場面タイトル");
        addInput(
            "step-title",
            "例：不思議な部屋",
            scene.title
        );

        addLabel("背景テーマ");
        addSelect(
            "step-theme",
            [
                ["normal", "通常"],
                ["horror", "ホラー"],
                ["happy", "ハッピー"],
                ["mystery", "ミステリー"]
            ],
            scene.theme || "normal"
        );

        addLabel("文章形式");
        addSelect(
            "step-mode",
            [
                ["page", "ページ形式"],
                ["dialogue", "会話形式"]
            ],
            scene.mode || "page"
        );

        addLabel("背景画像URL");
        addInput(
            "step-background",
            "画像のURL（任意）",
            scene.backgroundImage
        );

        const firstContent = scene.contents?.[0] || {};

        addLabel("話し手（会話形式の場合）");
        addInput(
            "step-speaker",
            "例：主人公",
            firstContent.speaker || ""
        );

        addLabel("ストーリー本文");
        addTextarea(
            "step-contents",
            "文章を入力してください。\n改行すると次の文章に分かれます。",
            (scene.contents || []).map(item => item.text).join("\n")
        );

    } else {
        const puzzle = existingData?.puzzle || {};

        addLabel("問題タイトル");
        addInput(
            "step-title",
            "例：最初の謎",
            puzzle.title
        );

        addLabel("問題文");
        addTextarea(
            "step-description",
            "問題文を入力してください",
            puzzle.description
        );

        addLabel("正解");
        addInput(
            "step-answer",
            "正解を入力",
            puzzle.answer
        );

        addLabel("ヒント");
        addTextarea(
            "step-hint",
            "ヒントを入力",
            puzzle.hint
        );

        addLabel("問題画像URL");
        addInput(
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

// =====================================
// 編集内容を取得
// =====================================

function collectEditorSteps() {
    const cards = [
        ...document.querySelectorAll("#editor-steps .editor-step")
    ];

    const steps = [];

    for (const card of cards) {
        if (card.dataset.type === "scene") {
            const title =
                card.querySelector(".step-title").value.trim();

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
                .filter(line => line !== "")
                .map(line => {
                    if (mode === "dialogue") {
                        return {
                            speaker: speaker || "？？？",
                            text: line
                        };
                    }

                    return { text: line };
                });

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
            const title =
                card.querySelector(".step-title").value.trim();

            const description =
                card.querySelector(".step-description").value.trim();

            const answer =
                card.querySelector(".step-answer").value.trim();

            const hint =
                card.querySelector(".step-hint").value.trim();

            const image =
                card.querySelector(".step-image").value.trim();

            if (!title || !description || !answer || !hint) {
                throw new Error(
                    "謎解きのタイトル・問題文・正解・ヒントを入力してください。"
                );
            }

            steps.push({
                type: "puzzle",
                puzzle: {
                    title,
                    description,
                    answer,
                    hint,
                    image
                }
            });
        }
    }

    if (steps.length === 0) {
        throw new Error(
            "ストーリーか謎解きを1つ以上追加してください。"
        );
    }

    return steps;
}

// =====================================
// 作品保存
// =====================================

document
    .querySelector("#editor-save-button")
    .addEventListener("click", saveEditorStory);

async function saveEditorStory() {
    if (!isAdmin()) return;

    const message =
        document.querySelector("#editor-message");

    const button =
        document.querySelector("#editor-save-button");

    const title =
        document.querySelector("#editor-title").value.trim();

    const description =
        document.querySelector("#editor-description").value.trim();

    const status =
        document.querySelector("#editor-status").value;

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

    const data = {
        title,
        description,
        status,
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

        message.textContent = "保存しました！";

        await loadPublishedStories();
        await loadAdminStories();

        alert("作品を保存しました！");

        showScreen(adminScreen);

    } catch (error) {
        console.error("作品保存エラー:", error);

        message.textContent =
            "保存できませんでした。Firebaseの設定を確認してください。";

    } finally {
        button.disabled = false;
        button.textContent = "作品を保存";
    }
}

// =====================================
// 編集画面から戻る
// =====================================

document
    .querySelector("#editor-back-button")
    .addEventListener("click", () => {
        showScreen(adminScreen);
    });

// =====================================
// 公開作品をFirebaseから読み込む
// =====================================

async function loadPublishedStories() {
    try {
        const q = query(
            collection(db, "stories"),
            where("status", "==", "公開中")
        );

        const snapshot = await getDocs(q);

        const firebaseStories = snapshot.docs.map(item => ({
            id: item.id,
            ...item.data()
        }));

        stories = [
            ...demoStories,
            ...firebaseStories
        ];

        displayStories();

    } catch (error) {
        console.error("公開作品読み込みエラー:", error);

        stories = [...demoStories];

        displayStories();
    }
}

// =====================================
// セーブデータ管理
// =====================================

function getAllSaves() {
    try {
        const savedText = localStorage.getItem(SAVE_KEY);

        if (!savedText) return {};

        const saves = JSON.parse(savedText);

        if (
            !saves ||
            typeof saves !== "object" ||
            Array.isArray(saves)
        ) {
            return {};
        }

        return saves;

    } catch (error) {
        console.error("セーブデータ読み込みエラー:", error);
        return {};
    }
}

function loadProgress(storyId) {
    const data = getAllSaves()[storyId];

    if (!data) return null;

    const story = stories.find(item => item.id === storyId);

    if (!story || !Array.isArray(story.steps)) return null;

    if (
        !Number.isInteger(data.stepIndex) ||
        data.stepIndex < 0 ||
        data.stepIndex >= story.steps.length
    ) {
        return null;
    }

    const step = story.steps[data.stepIndex];

    if (
        step.type === "scene" &&
        (
            !Number.isInteger(data.contentIndex) ||
            data.contentIndex < 0 ||
            data.contentIndex >= step.scene.contents.length
        )
    ) {
        return null;
    }

    if (
        step.type === "puzzle" &&
        typeof data.currentPuzzleSolved !== "boolean"
    ) {
        return null;
    }

    return data;
}

function saveProgress() {
    if (!currentStory) return;

    const saves = getAllSaves();

    saves[currentStory.id] = {
        stepIndex,
        contentIndex,
        hintCount,
        currentPuzzleSolved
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

function deleteSave(storyId) {
    const saves = getAllSaves();

    delete saves[storyId];

    try {
        localStorage.setItem(
            SAVE_KEY,
            JSON.stringify(saves)
        );
    } catch (error) {
        console.error("セーブ削除エラー:", error);
    }
}

// =====================================
// 公開作品一覧
// =====================================

function displayStories() {
    storyList.innerHTML = "";

    const publishedStories = stories.filter(
        story => story.status === "公開中"
    );

    if (publishedStories.length === 0) {
        storyList.appendChild(
            makeElement(
                "p",
                "empty-message",
                "まだ公開されている作品はありません。"
            )
        );

        return;
    }

    publishedStories.forEach(story => {
        const card = makeElement("div", "story-card");

        card.appendChild(
            makeElement("h3", "", story.title)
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

// =====================================
// 作品選択
// =====================================

function selectStory(story) {
    const savedData = loadProgress(story.id);

    if (!savedData) {
        startStory(story);
        return;
    }

    const choice = confirm(
        "この作品には中断データがあります。\n\n" +
        "OK：続きから\n" +
        "キャンセル：最初から"
    );

    if (choice) {
        continueStory(story);
    } else {
        const restart = confirm(
            "最初から始めますか？\n" +
            "以前の中断データは削除されます。"
        );

        if (restart) {
            startStory(story);
        }
    }
}

// =====================================
// ゲーム開始
// =====================================

function startStory(story) {
    deleteSave(story.id);

    currentStory = story;
    currentStoryDocumentId = story.id;

    stepIndex = 0;
    contentIndex = 0;
    hintCount = 0;
    currentPuzzleSolved = false;

    changeTheme("normal");

    showCurrentStep();
}

function continueStory(story) {
    const data = loadProgress(story.id);

    if (!data) {
        showScreen(menuScreen);
        return;
    }

    currentStory = story;
    currentStoryDocumentId = story.id;

    stepIndex = data.stepIndex;
    contentIndex = data.contentIndex || 0;
    hintCount = data.hintCount || 0;
    currentPuzzleSolved = data.currentPuzzleSolved || false;

    showCurrentStep();
}

// =====================================
// 現在のステップ表示
// =====================================

function showCurrentStep() {
    if (!currentStory) return;

    if (stepIndex >= currentStory.steps.length) {
        showClearScreen();
        return;
    }

    const step = currentStory.steps[stepIndex];

    if (step.type === "scene") {
        displayScene(step.scene);
        showScreen(storyScreen);
        pausedScreen = storyScreen;
    } else if (step.type === "puzzle") {
        showPuzzle(step.puzzle);
    }

    saveProgress();
}

// =====================================
// ストーリー表示
// =====================================

function displayScene(scene) {
    changeTheme(scene.theme, scene.backgroundImage);
    displayStoryContent(scene);
}

function displayStoryContent(scene) {
    const content = scene.contents[contentIndex];

    document.querySelector("#scene-title").textContent =
        scene.title;

    let totalContents = 0;
    let currentNumber = 0;

    currentStory.steps.forEach((step, index) => {
        if (step.type === "scene") {
            totalContents += step.scene.contents.length;

            if (index < stepIndex) {
                currentNumber += step.scene.contents.length;
            }
        }
    });

    currentNumber += contentIndex + 1;

    document.querySelector("#story-progress").textContent =
        currentNumber + " / " + totalContents;

    document.querySelector("#story-speaker").textContent =
        scene.mode === "dialogue" ? (content.speaker || "") : "";

    document.querySelector("#story-text").textContent =
        content.text;
}

// =====================================
// ストーリーの次へ
// =====================================

document
    .querySelector("#story-next-button")
    .addEventListener("click", () => {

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
// 謎解き画面
// =====================================

function showPuzzle(puzzle) {
    document.querySelector("#puzzle-title").textContent =
        puzzle.title;

    document.querySelector("#puzzle-description").textContent =
        puzzle.description;

    const imageArea =
        document.querySelector("#puzzle-image-area");

    imageArea.innerHTML = "";

    if (puzzle.image) {
        const image = makeElement("img");

        image.src = puzzle.image;
        image.alt = "問題画像";

        imageArea.appendChild(image);
    }

    document.querySelector("#puzzle-answer").value = "";
    document.querySelector("#puzzle-feedback").textContent = "";
    document.querySelector("#hint-content").textContent = "";

    const answerInput =
        document.querySelector("#puzzle-answer");

    const submitButton =
        document.querySelector("#puzzle-submit-button");

    const hintButton =
        document.querySelector("#hint-button");

    const nextButton =
        document.querySelector("#puzzle-next-button");

    answerInput.disabled = currentPuzzleSolved;
    submitButton.hidden = currentPuzzleSolved;
    hintButton.disabled = currentPuzzleSolved;
    nextButton.hidden = !currentPuzzleSolved;

    if (currentPuzzleSolved) {
        document.querySelector("#puzzle-feedback").textContent =
            "正解！謎が解けた！";
    }

    showScreen(puzzleScreen);
    pausedScreen = puzzleScreen;
}

// =====================================
// 解答判定
// =====================================

document
    .querySelector("#puzzle-submit-button")
    .addEventListener("click", () => {

        if (!currentStory || currentPuzzleSolved) return;

        const step = currentStory.steps[stepIndex];

        if (!step || step.type !== "puzzle") return;

        const answer =
            document.querySelector("#puzzle-answer").value.trim();

        const feedback =
            document.querySelector("#puzzle-feedback");

        if (!answer) {
            feedback.textContent = "答えを入力してください。";
            return;
        }

        if (answer === step.puzzle.answer) {
            currentPuzzleSolved = true;

            feedback.textContent = "正解！謎が解けた！";

            document.querySelector("#puzzle-answer").disabled = true;
            document.querySelector("#puzzle-submit-button").hidden = true;
            document.querySelector("#hint-button").disabled = true;
            document.querySelector("#puzzle-next-button").hidden = false;

            saveProgress();

        } else {
            feedback.textContent =
                "残念。不正解です。もう一度考えてみよう！";
        }
    });

document
    .querySelector("#puzzle-answer")
    .addEventListener("keydown", event => {

        if (event.key === "Enter") {
            document.querySelector("#puzzle-submit-button").click();
        }
    });

// =====================================
// 正解後の次へ
// =====================================

document
    .querySelector("#puzzle-next-button")
    .addEventListener("click", () => {

        if (!currentStory || !currentPuzzleSolved) return;

        stepIndex++;
        contentIndex = 0;
        currentPuzzleSolved = false;

        showCurrentStep();
    });

// =====================================
// ヒント
// =====================================

document
    .querySelector("#hint-button")
    .addEventListener("click", () => {

        if (!currentStory || currentPuzzleSolved) return;

        const step = currentStory.steps[stepIndex];

        if (!step || step.type !== "puzzle") return;

        hintCount++;

        document.querySelector("#hint-content").textContent =
            "ヒント：" + step.puzzle.hint;

        saveProgress();
    });

// =====================================
// クリア画面
// =====================================

function showClearScreen() {
    document.querySelector("#clear-story-title").textContent =
        currentStory.title;

    document.querySelector("#clear-hint-count").textContent =
        hintCount + " 回";

    deleteSave(currentStory.id);

    changeTheme("happy");

    showScreen(clearScreen);
}

document
    .querySelector("#clear-menu-button")
    .addEventListener("click", returnToMenu);

// =====================================
// 中断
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

document
    .querySelector("#pause-button")
    .addEventListener("click", pauseGame);

document
    .querySelector("#puzzle-pause-button")
    .addEventListener("click", pauseGame);

// =====================================
// 再開
// =====================================

document
    .querySelector("#resume-button")
    .addEventListener("click", () => {
        if (pausedScreen) {
            showScreen(pausedScreen);
        }
    });

// =====================================
// 最初からやり直す
// =====================================

document
    .querySelector("#restart-button")
    .addEventListener("click", () => {

        if (confirm("最初からやり直しますか？")) {
            if (currentStory) {
                startStory(currentStory);
            } else {
                showScreen(menuScreen);
            }
        }
    });

// =====================================
// メニューへ戻る
// =====================================

function returnToMenu() {
    saveProgress();

    currentStory = null;
    currentStoryDocumentId = null;

    stepIndex = 0;
    contentIndex = 0;
    hintCount = 0;
    currentPuzzleSolved = false;

    document.body.classList.remove(
        "theme-horror",
        "theme-happy",
        "theme-mystery",
        "theme-normal"
    );

    document.body.style.backgroundImage = "";

    displayStories();
    showScreen(menuScreen);
}

document
    .querySelector("#return-menu-button")
    .addEventListener("click", returnToMenu);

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

    const allowedThemes = [
        "horror",
        "happy",
        "mystery",
        "normal"
    ];

    if (allowedThemes.includes(theme)) {
        document.body.classList.add("theme-" + theme);
    } else {
        document.body.classList.add("theme-normal");
    }

    if (backgroundImage) {
        document.body.style.backgroundImage =
            `url("${backgroundImage}")`;
    } else {
        document.body.style.backgroundImage = "";
    }
}

// =====================================
// ページを閉じるときに保存
// =====================================

window.addEventListener("pagehide", () => {
    saveProgress();
});

// =====================================
// 初期設定
// =====================================

stories = [...demoStories];

displayStories();
showScreen(menuScreen);

loadPublishedStories();
