/**
 * 极简TV远程配置 v3（与 v2 独立，不兼容旧格式）
 *
 * 定稿范围：只配置订阅、数据代理、外观三链路。
 *   - subscriptions:    string[] 混合订阅链接（可拖拽排序，增删行）
 *                       出现即全量替换设备全部订阅，完全以远程清单为准
 *   - activeType:       "live" | "vod"，可选，含「不指定」（不指定则不输出）
 *   - dataProxy:        "auto" | "off"，可选，含「不指定」
 *   - themeColor:       主题色 id（7 色），可选，含「不指定」
 *   - font:             {key, name, type}（8 种字体），可选，含「不指定」
 *   - fontScale:        1.0–2.0 字号，可选，含「不指定」
 * 顶层固定输出 version: 3 与 dtaId（毫秒时间戳，导出时刷新）。
 * 所有字段可选：未填 / 不指定 的字段不出现在输出 JSON 中。
 * 远程配置在设备上生效时，订阅 / 数据代理 / 外观在应用内锁定，
 * 删除远程配置后才可修改。
 * 导入 v3 配置时，未知字段会被原样保留并在导出时带回；
 * version / dtaId 不保留（导出时重新生成）。
 */

const CONFIG_VERSION = 3;
const KNOWN_FIELDS = [
  "version", "dtaId", "subscriptions", "activeType",
  "dataProxy", "themeColor", "font", "fontScale",
];

/** 主题色（与应用 AppTheme.colors 一致，color 为色卡展示色）。 */
const THEME_COLORS = [
  { id: "red", name: "经典红", color: "#E50914" },
  { id: "blue", name: "天空蓝", color: "#1677FF" },
  { id: "green", name: "翡翠绿", color: "#178A4C" },
  { id: "orange", name: "活力橙", color: "#E86A00" },
  { id: "purple", name: "梦幻紫", color: "#7C3AED" },
  { id: "teal", name: "清新青", color: "#0D9488" },
  { id: "pink", name: "樱花粉", color: "#E91E63" },
];

/** 字体（与应用字体清单 font.json 一致）。 */
const FONTS = [
  { key: "system", name: "系统", type: "ttf" },
  { key: "kaiti", name: "楷体", type: "ttf" },
  { key: "wanzi", name: "丸子体", type: "ttf" },
  { key: "saobao", name: "骚包体", type: "otf" },
  { key: "wenyi", name: "文艺体", type: "ttf" },
  { key: "xiaowei", name: "小薇体", type: "otf" },
  { key: "yahei", name: "微软雅黑", type: "ttf" },
  { key: "HYZY", name: "汉仪正圆", type: "ttf" },
];

/** 字号档位（与应用字体设置一致）。 */
const FONT_SCALES = [1.0, 1.2, 1.4, 1.6, 1.8, 2.0];

/* ------------------------------------------------------------------ */
/* 纯逻辑（无 DOM 依赖，可在 Node 下直接 require 做单元验证）            */
/* ------------------------------------------------------------------ */

/** 校验单条订阅链接：非空时必须是 http(s) URL。返回错误文案或 null。 */
function validateSubscriptionUrl(value) {
  const url = String(value == null ? "" : value).trim();
  if (!url) return null; // 空行视为未填，导出时忽略
  let parsed;
  try {
    parsed = new URL(url);
  } catch (e) {
    return "订阅链接格式不正确：" + url;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return "订阅链接必须以 http:// 或 https:// 开头：" + url;
  }
  return null;
}

/**
 * 由表单状态组装输出配置。未填字段不输出。
 * @param {{subscriptions?: string[],
 *          activeType?: string, dataProxy?: string, themeColor?: string,
 *          font?: string, fontScale?: string|number, preserved?: Object}} state
 *          font 传字体 key，导出时展开为 {key, name, type} 对象。
 * @param {number} [now] dtaId，默认当前毫秒时间戳（导出时刷新）
 */
function buildConfig(state, now) {
  const config = {
    version: CONFIG_VERSION,
    dtaId: typeof now === "number" ? now : Date.now(),
  };

  const subscriptions = (Array.isArray(state.subscriptions) ? state.subscriptions : [])
    .map((item) => String(item == null ? "" : item).trim())
    .filter((item) => item !== "");
  if (subscriptions.length > 0) {
    config.subscriptions = subscriptions;
  }

  if (state.activeType === "live" || state.activeType === "vod") {
    config.activeType = state.activeType;
  }

  if (state.dataProxy === "auto" || state.dataProxy === "off") {
    config.dataProxy = state.dataProxy;
  }

  if (THEME_COLORS.some((c) => c.id === state.themeColor)) {
    config.themeColor = state.themeColor;
  }

  const font = FONTS.find((f) => f.key === state.font);
  if (font) {
    config.font = { key: font.key, name: font.name, type: font.type };
  }

  const fontScale = Number(state.fontScale);
  if (FONT_SCALES.includes(fontScale)) {
    config.fontScale = fontScale;
  }

  // 导入时保留的未知 v3 字段原样带回，但不得覆盖已知字段。
  if (state.preserved && typeof state.preserved === "object") {
    Object.keys(state.preserved).forEach((key) => {
      if (!KNOWN_FIELDS.includes(key)) config[key] = state.preserved[key];
    });
  }

  return config;
}

/**
 * 解析并校验导入的配置文本。只认 version: 3。
 * @returns {{ok: true, data: Object} | {ok: false, error: string}}
 */
function parseConfigText(text) {
  let data;
  try {
    data = JSON.parse(String(text == null ? "" : text).trim());
  } catch (e) {
    return { ok: false, error: "不是有效的 JSON，无法导入" };
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, error: "配置格式不正确：顶层应为 JSON 对象" };
  }
  if (data.version !== CONFIG_VERSION) {
    const found = data.version === undefined ? "未标注版本" : "version: " + JSON.stringify(data.version);
    return { ok: false, error: "不支持的配置版本（" + found + "），本页仅支持 version: 3" };
  }
  if (data.subscriptions !== undefined) {
    if (!Array.isArray(data.subscriptions) || data.subscriptions.some((item) => typeof item !== "string")) {
      return { ok: false, error: "subscriptions 应为字符串数组" };
    }
    for (const item of data.subscriptions) {
      const error = validateSubscriptionUrl(item);
      if (error) return { ok: false, error: error };
    }
  }
  if (data.activeType !== undefined && data.activeType !== "live" && data.activeType !== "vod") {
    return { ok: false, error: 'activeType 只能是 "live" 或 "vod"' };
  }
  if (data.dataProxy !== undefined && data.dataProxy !== "auto" && data.dataProxy !== "off") {
    return { ok: false, error: 'dataProxy 只能是 "auto" 或 "off"' };
  }
  if (data.themeColor !== undefined && !THEME_COLORS.some((c) => c.id === data.themeColor)) {
    return { ok: false, error: "themeColor 不是可选主题色" };
  }
  if (
    data.font !== undefined &&
    (!data.font || typeof data.font !== "object" || !FONTS.some((f) => f.key === data.font.key))
  ) {
    return { ok: false, error: "font 应为 {key, name, type} 且 key 是可选字体" };
  }
  if (data.fontScale !== undefined && !FONT_SCALES.includes(Number(data.fontScale))) {
    return { ok: false, error: "fontScale 应为 " + FONT_SCALES.join(" / ") + " 之一" };
  }
  return { ok: true, data: data };
}

/* ------------------------------------------------------------------ */
/* 表单生成器（沿用旧 tv-setting 的 FormBuilder 骨架，扩展分组/单选）     */
/* ------------------------------------------------------------------ */

class FormBuilder {
  constructor(formContainer) {
    this.formContainer = formContainer;
    this.sections = [];
    this.currentSection = null;
    this.preserved = {}; // 导入的未知 v3 字段，导出时原样带回
    this.onChange = null; // 表单任意变化时回调（刷新输出预览）
    this._toastTimer = null;
  }

  showToast(message, type) {
    let toast = document.querySelector(".toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.className = "toast";
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.toggle("toast-error", type === "error");
    toast.classList.add("toast-visible");
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => toast.classList.remove("toast-visible"), 3200);
  }

  _notifyChange() {
    if (typeof this.onChange === "function") this.onChange();
  }

  /** 新增一个分组，后续 add*Field 都归入该分组。 */
  addSection(title, description) {
    this.currentSection = { title: title, description: description || "", fields: [] };
    this.sections.push(this.currentSection);
    return this;
  }

  _addField(field) {
    if (!this.currentSection) this.addSection("");
    this.currentSection.fields.push(field);
    return this;
  }

  /** 可拖拽排序的字符串数组字段（如 subscriptions）。 */
  addSortableArrayField(id, label, description, itemPlaceholder) {
    return this._addField({
      type: "sortable-array",
      id: id,
      label: label,
      description: description || "",
      itemPlaceholder: itemPlaceholder || "",
    });
  }

  /**
   * 分段单选字段。options: [{value, label, description?}]，
   * value 为 "" 表示「不指定」，导出时不输出该字段。
   */
  addRadioField(id, label, description, options, defaultValue) {
    return this._addField({
      type: "radio",
      id: id,
      label: label,
      description: description || "",
      options: options || [],
      defaultValue: defaultValue || "",
    });
  }

  render() {
    this.formContainer.innerHTML = "";
    this.sections.forEach((section) => {
      const sectionElement = document.createElement("section");
      sectionElement.className = "form-section";
      if (section.title) {
        const title = document.createElement("h2");
        title.className = "section-title";
        title.textContent = section.title;
        sectionElement.appendChild(title);
      }
      if (section.description) {
        const desc = document.createElement("p");
        desc.className = "section-description";
        desc.textContent = section.description;
        sectionElement.appendChild(desc);
      }
      section.fields.forEach((field) => sectionElement.appendChild(this._renderField(field)));
      this.formContainer.appendChild(sectionElement);
    });
    this.formContainer.addEventListener("input", () => this._notifyChange());
    this.formContainer.addEventListener("change", () => this._notifyChange());
  }

  _renderField(field) {
    const fieldElement = document.createElement("div");
    fieldElement.className = "form-field " + field.type + "-field";

    const labelElement = document.createElement("span");
    labelElement.className = "field-label";
    labelElement.textContent = field.label;
    fieldElement.appendChild(labelElement);

    if (field.description) {
      const descriptionElement = document.createElement("div");
      descriptionElement.className = "description";
      descriptionElement.textContent = field.description;
      fieldElement.appendChild(descriptionElement);
    }

    if (field.type === "sortable-array") this._renderSortableArrayField(fieldElement, field);
    else if (field.type === "radio") this._renderRadioField(fieldElement, field);
    return fieldElement;
  }

  /* ---------------- 分段单选 ---------------- */

  _renderRadioField(container, field) {
    const group = document.createElement("div");
    group.className = "segmented";
    group.setAttribute("role", "radiogroup");
    group.setAttribute("aria-label", field.label);

    const optionDesc = document.createElement("div");
    optionDesc.className = "option-description";

    const syncDesc = () => {
      const checked = group.querySelector('input[name="' + field.id + '"]:checked');
      const option = field.options.find((opt) => opt.value === (checked ? checked.value : ""));
      optionDesc.textContent = option && option.description ? option.description : "";
      optionDesc.hidden = !optionDesc.textContent;
    };

    field.options.forEach((option) => {
      const label = document.createElement("label");
      label.className = "segmented-option";
      const input = document.createElement("input");
      input.type = "radio";
      input.name = field.id;
      input.value = option.value;
      input.checked = option.value === field.defaultValue;
      input.addEventListener("change", syncDesc);
      const text = document.createElement("span");
      if (option.color) {
        const dot = document.createElement("i");
        dot.className = "color-dot";
        dot.style.background = option.color;
        text.appendChild(dot);
      }
      text.appendChild(document.createTextNode(option.label));
      label.appendChild(input);
      label.appendChild(text);
      group.appendChild(label);
    });

    container.appendChild(group);
    container.appendChild(optionDesc);
    syncDesc();
  }

  _getRadioValue(id) {
    const checked = this.formContainer.querySelector('input[name="' + id + '"]:checked');
    return checked ? checked.value : "";
  }

  _setRadioValue(id, value) {
    const inputs = this.formContainer.querySelectorAll('input[name="' + id + '"]');
    let matched = false;
    inputs.forEach((input) => {
      input.checked = input.value === value;
      if (input.checked) matched = true;
    });
    if (!matched && inputs.length > 0) inputs[0].checked = true;
    const first = inputs[0];
    if (first) first.dispatchEvent(new Event("change", { bubbles: true }));
  }

  /* ---------------- 可排序数组 ---------------- */

  _renderSortableArrayField(container, field) {
    const arrayContainer = document.createElement("div");
    arrayContainer.className = "sortable-array-container";

    const itemsList = document.createElement("ul");
    itemsList.className = "sortable-items-list";
    itemsList.id = field.id;
    itemsList.appendChild(this._createSortableItem(field, ""));
    arrayContainer.appendChild(itemsList);

    const addButton = document.createElement("button");
    addButton.type = "button";
    addButton.className = "add-item-btn";
    addButton.textContent = "＋ 添加订阅链接";
    addButton.addEventListener("click", () => {
      // 已有空行时先定位到空行，避免堆积空行。
      const emptyInput = Array.from(itemsList.querySelectorAll(".sortable-item-input")).find(
        (input) => input.value.trim() === ""
      );
      if (emptyInput) {
        emptyInput.focus();
        return;
      }
      const item = this._createSortableItem(field, "");
      itemsList.appendChild(item);
      item.querySelector(".sortable-item-input").focus();
      this._notifyChange();
    });
    arrayContainer.appendChild(addButton);
    container.appendChild(arrayContainer);
    this._initSortable(itemsList);
  }

  _createSortableItem(field, value) {
    const item = document.createElement("li");
    item.className = "sortable-item";

    const dragHandle = document.createElement("span");
    dragHandle.className = "drag-handle";
    dragHandle.textContent = "⠿";
    dragHandle.title = "拖动排序";
    dragHandle.setAttribute("aria-hidden", "true");
    // 仅从手柄发起拖拽，输入框内可正常选字/粘贴。
    dragHandle.addEventListener("pointerdown", () => {
      item.draggable = true;
      const release = () => {
        if (!item.classList.contains("dragging")) item.draggable = false;
        document.removeEventListener("pointerup", release);
      };
      document.addEventListener("pointerup", release);
    });

    const input = document.createElement("input");
    input.type = "url";
    input.className = "sortable-item-input";
    input.placeholder = field.itemPlaceholder || "";
    input.value = value || "";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.setAttribute("aria-label", field.label);
    input.addEventListener("blur", () => {
      input.classList.toggle("invalid", !!validateSubscriptionUrl(input.value));
    });
    input.addEventListener("input", () => input.classList.remove("invalid"));

    const makeMoveBtn = (text, title, offset) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "row-btn";
      btn.textContent = text;
      btn.title = title;
      btn.setAttribute("aria-label", title);
      btn.addEventListener("click", () => {
        const sibling = offset < 0 ? item.previousElementSibling : item.nextElementSibling;
        if (!sibling) return;
        if (offset < 0) item.parentNode.insertBefore(item, sibling);
        else item.parentNode.insertBefore(sibling, item);
        btn.focus();
        this._notifyChange();
      });
      return btn;
    };

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "row-btn delete-item-btn";
    deleteBtn.textContent = "×";
    deleteBtn.title = "删除此行";
    deleteBtn.setAttribute("aria-label", "删除此行");
    deleteBtn.addEventListener("click", () => {
      if (item.parentNode.children.length <= 1) {
        input.value = ""; // 至少保留一行
        input.classList.remove("invalid");
      } else {
        item.parentNode.removeChild(item);
      }
      this._notifyChange();
    });

    item.addEventListener("dragstart", (e) => {
      item.classList.add("dragging");
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", "");
      }
    });
    item.addEventListener("dragend", () => {
      item.classList.remove("dragging");
      item.draggable = false;
      this._notifyChange();
    });

    item.appendChild(dragHandle);
    item.appendChild(input);
    item.appendChild(makeMoveBtn("↑", "上移", -1));
    item.appendChild(makeMoveBtn("↓", "下移", 1));
    item.appendChild(deleteBtn);
    return item;
  }

  _initSortable(container) {
    container.addEventListener("dragover", (e) => {
      e.preventDefault();
      const draggingItem = container.querySelector(".dragging");
      if (!draggingItem) return;
      const afterElement = Array.from(
        container.querySelectorAll(".sortable-item:not(.dragging)")
      ).reduce(
        (closest, child) => {
          const box = child.getBoundingClientRect();
          const offset = e.clientY - box.top - box.height / 2;
          return offset < 0 && offset > closest.offset
            ? { offset: offset, element: child }
            : closest;
        },
        { offset: Number.NEGATIVE_INFINITY }
      ).element;
      if (afterElement) container.insertBefore(draggingItem, afterElement);
      else container.appendChild(draggingItem);
    });
    container.addEventListener("drop", (e) => e.preventDefault());
  }

  _getSortableValues(id) {
    const container = document.getElementById(id);
    if (!container) return [];
    return Array.from(container.querySelectorAll(".sortable-item-input")).map(
      (input) => input.value
    );
  }

  _setSortableValues(field, values) {
    const container = document.getElementById(field.id);
    if (!container) return;
    container.innerHTML = "";
    const list = Array.isArray(values) && values.length > 0 ? values : [""];
    list.forEach((value) => container.appendChild(this._createSortableItem(field, value)));
  }

  /* ---------------- 数据进出 ---------------- */

  /** 读取当前表单状态（未做 URL 校验）。 */
  getState() {
    return {
      subscriptions: this._getSortableValues("subscriptions"),
      activeType: this._getRadioValue("activeType"),
      dataProxy: this._getRadioValue("dataProxy"),
      themeColor: this._getRadioValue("themeColor"),
      font: this._getRadioValue("font"),
      fontScale: this._getRadioValue("fontScale"),
      preserved: this.preserved,
    };
  }

  /** 组装输出配置，dtaId 刷新为当前毫秒时间戳。 */
  getData() {
    return buildConfig(this.getState(), Date.now());
  }

  /** 导出前校验；返回错误文案或 null，并标记/定位首个无效输入框。 */
  validate() {
    const container = document.getElementById("subscriptions");
    if (!container) return null;
    for (const input of container.querySelectorAll(".sortable-item-input")) {
      const error = validateSubscriptionUrl(input.value);
      input.classList.toggle("invalid", !!error);
      if (error) {
        input.focus();
        return error;
      }
    }
    return null;
  }

  /**
   * 用导入数据回填表单（调用前须已通过 parseConfigText 校验）。
   * 缺失字段回到默认/不指定；未知字段保留待导出带回。
   */
  initializeWithData(data) {
    this.preserved = {};
    Object.keys(data).forEach((key) => {
      if (!KNOWN_FIELDS.includes(key)) {
        this.preserved[key] = JSON.parse(JSON.stringify(data[key]));
      }
    });

    this.sections.forEach((section) =>
      section.fields.forEach((field) => {
        if (field.type === "sortable-array") {
          this._setSortableValues(field, data[field.id]);
        } else if (field.type === "radio") {
          // font 导出为对象、fontScale 为数字，回填单选时取 key / 转字符串。
          let value = data[field.id];
          if (field.id === "font") value = value && value.key;
          if (field.id === "fontScale" && value !== undefined) value = String(Number(value).toFixed(1));
          this._setRadioValue(field.id, value === undefined || value === null ? field.defaultValue : value);
        }
      })
    );
    this._notifyChange();
    return Object.keys(this.preserved).length;
  }

  /** 清空重置：订阅留一空行，activeType 回不指定，丢弃保留字段。 */
  reset() {
    this.initializeWithData({ version: CONFIG_VERSION });
  }
}

/* ------------------------------------------------------------------ */
/* 数据工具：下载 / 复制 / 读剪贴板                                     */
/* ------------------------------------------------------------------ */

class DataUtils {
  static downloadJSON(data, filename) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename || "form_data.json";
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }, 100);
  }

  static async copyJSONToClipboard(data) {
    const text = JSON.stringify(data, null, 2);
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      // 非安全上下文等场景下 Clipboard API 不可用，走传统兜底。
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch (err) {
        ok = false;
      }
      document.body.removeChild(textarea);
      return ok;
    }
  }

  /** 读取剪贴板文本；失败（无权限等）抛错，由调用方走粘贴兜底。 */
  static async readClipboardText() {
    if (!navigator.clipboard || !navigator.clipboard.readText) {
      throw new Error("当前环境不支持读取剪贴板");
    }
    return navigator.clipboard.readText();
  }
}

/* ------------------------------------------------------------------ */
/* 页面初始化                                                           */
/* ------------------------------------------------------------------ */

function initPage() {
  const formBuilder = new FormBuilder(document.getElementById("formFields"));

  formBuilder
    .addSection("订阅", "直播与影视订阅链接混排在同一列表中，顺序即配置中的顺序。")
    .addSortableArrayField(
      "subscriptions",
      "订阅链接",
      "每行一个 http(s):// 链接，可拖动手柄或用 ↑↓ 调整顺序；空行不输出，全部为空则不输出 subscriptions。",
      "输入订阅链接，如 https://example.com/list.m3u"
    )
    .addRadioField(
      "activeType",
      "默认进入",
      "应用配置后默认进入的类型；不指定则不改变设备当前选择。",
      [
        { value: "", label: "不指定" },
        { value: "live", label: "直播" },
        { value: "vod", label: "影视" },
      ],
      ""
    );
  formBuilder
    .addSection("数据代理", "订阅与更新等数据访问的线路方式。")
    .addRadioField(
      "dataProxy",
      "数据代理",
      "不指定则不改变设备当前设置。",
      [
        { value: "", label: "不指定" },
        { value: "auto", label: "自动", description: "中文时走代理，失败回退直连。" },
        { value: "off", label: "关", description: "始终直连。" },
      ],
      ""
    )
    .addSection("外观", "主题色、字体与字号。")
    .addRadioField(
      "themeColor",
      "主题色",
      "不指定则不改变设备当前设置。",
      [{ value: "", label: "不指定" }].concat(
        THEME_COLORS.map((c) => ({ value: c.id, label: c.name, color: c.color }))
      ),
      ""
    )
    .addRadioField(
      "font",
      "字体",
      "不指定则不改变设备当前设置。",
      [{ value: "", label: "不指定" }].concat(FONTS.map((f) => ({ value: f.key, label: f.name }))),
      ""
    )
    .addRadioField(
      "fontScale",
      "字号",
      "不指定则不改变设备当前设置。",
      [{ value: "", label: "不指定" }].concat(
        FONT_SCALES.map((v) => ({ value: v.toFixed(1), label: v.toFixed(1) }))
      ),
      ""
    );

  formBuilder.render();

  const preview = document.getElementById("jsonPreview");
  const refreshPreview = () => {
    preview.textContent = JSON.stringify(formBuilder.getData(), null, 2);
  };
  formBuilder.onChange = refreshPreview;
  refreshPreview();

  const exportConfig = () => {
    const error = formBuilder.validate();
    if (error) {
      formBuilder.showToast(error, "error");
      return null;
    }
    return formBuilder.getData(); // dtaId 在此刷新
  };

  document.getElementById("downloadBtn").addEventListener("click", () => {
    const data = exportConfig();
    if (!data) return;
    DataUtils.downloadJSON(data, "form_data.json");
    refreshPreview();
    formBuilder.showToast("已下载 form_data.json");
  });

  document.getElementById("copyJsonBtn").addEventListener("click", async () => {
    const data = exportConfig();
    if (!data) return;
    const success = await DataUtils.copyJSONToClipboard(data);
    refreshPreview();
    formBuilder.showToast(
      success ? "JSON 已复制到剪贴板" : "复制到剪贴板失败",
      success ? "success" : "error"
    );
  });

  document.getElementById("resetBtn").addEventListener("click", () => {
    formBuilder.reset();
    formBuilder.showToast("已清空重置");
  });

  /* 导入：剪贴板优先，读取失败时弹粘贴框兜底。只认 version: 3。 */
  const pasteModal = document.getElementById("pasteModal");
  const pasteTextarea = document.getElementById("pasteTextarea");

  const importFromText = (text) => {
    const result = parseConfigText(text);
    if (!result.ok) {
      formBuilder.showToast(result.error, "error");
      return false;
    }
    const preservedCount = formBuilder.initializeWithData(result.data);
    formBuilder.showToast(
      preservedCount > 0
        ? "已导入 v3 配置（另有 " + preservedCount + " 个本页暂无控件的字段，导出时将原样保留）"
        : "已导入 v3 配置"
    );
    return true;
  };

  document.getElementById("initFromClipboardBtn").addEventListener("click", async () => {
    try {
      const text = await DataUtils.readClipboardText();
      if (!text || !text.trim()) {
        formBuilder.showToast("剪贴板为空，没有可导入的配置", "error");
        return;
      }
      importFromText(text);
    } catch (e) {
      pasteTextarea.value = "";
      pasteModal.hidden = false;
      pasteTextarea.focus();
    }
  });

  document.getElementById("pasteCancelBtn").addEventListener("click", () => {
    pasteModal.hidden = true;
  });
  document.getElementById("pasteConfirmBtn").addEventListener("click", () => {
    if (importFromText(pasteTextarea.value)) pasteModal.hidden = true;
  });
  pasteModal.addEventListener("click", (e) => {
    if (e.target === pasteModal) pasteModal.hidden = true;
  });
}

if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", initPage);
}

// Node 下导出纯逻辑便于本地验证；浏览器中无 module，自动跳过。
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    CONFIG_VERSION, KNOWN_FIELDS, THEME_COLORS, FONTS, FONT_SCALES,
    validateSubscriptionUrl, buildConfig, parseConfigText,
  };
}
