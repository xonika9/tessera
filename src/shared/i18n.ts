/**
 * Lightweight RU/EN dictionary. `ru` is typed against the English keys, so a
 * missing translation is a type error; the unit test also checks parity.
 */
export type Locale = "en" | "ru";
export type LanguagePreference = "auto" | Locale;
type Params = Record<string, string | number>;
type Message = string | ((p: Params) => string);

const enPlural = (n: number, one: string, other: string) => (n === 1 ? one : other);
const ruRules = new Intl.PluralRules("ru");
const ruPlural = (n: number, one: string, few: string, many: string) => {
  const form = ruRules.select(n);
  return form === "one" ? one : form === "few" ? few : many;
};

export const en = {
  "app.searchBookmarks": "Search bookmarks",
  "app.rootFolders": "Bookmark folders",
  "app.breadcrumb": "Breadcrumb",
  "app.emptyFolder": "This folder is empty",
  "app.dockEmpty": "Dock folder “{title}” is empty",
  "app.dockHint": "Double-click to open “{title}”",

  "menu.search": "Search",
  "menu.searchEllipsis": "Search…",
  "menu.addBookmark": "Add bookmark",
  "menu.addFolder": "Add folder",
  "menu.bookmarkManager": "Bookmark Manager",
  "menu.paste": "Paste",
  "menu.settings": "Settings",
  "menu.openNewTab": "Open in new tab",
  "menu.openNewWindow": "Open in new window",
  "menu.openIncognito": "Open in incognito window",
  "menu.openAll": "Open all bookmarks",
  "menu.openAllWindow": "Open all in new window",
  "menu.openAllIncognito": "Open all in incognito window",
  "menu.cut": "Cut",
  "menu.copy": "Copy",
  "menu.edit": "Edit…",
  "menu.delete": "Delete…",
  "menu.icon": "Icon…",

  "dialog.cancel": "Cancel",
  "dialog.save": "Save",
  "dialog.add": "Add",
  "dialog.done": "Done",
  "dialog.delete": "Delete",
  "dialog.name": "Name",
  "dialog.url": "URL",
  "bookmark.addTitle": "Add bookmark",
  "bookmark.editTitle": "Edit bookmark",
  "bookmark.namePlaceholder": "Bookmark name",
  "bookmark.invalidUrl": "Enter a valid URL",
  "folder.addTitle": "Add folder",
  "folder.renameTitle": "Rename folder",
  "folder.defaultName": "New folder",
  "folder.nameRequired": "Enter a folder name",
  "delete.titleOne": "Delete “{title}”?",
  "delete.titleMany": (p: Params) => `Delete ${p.count} items?`,
  "delete.more": (p: Params) => `…and ${p.count} more`,
  "delete.nested": (p: Params) =>
    `This also deletes ${p.count} ${enPlural(Number(p.count), "bookmark", "bookmarks")} inside ${
      Number(p.folders) === 1 ? "the folder" : "these folders"
    }. `,
  "delete.irreversible": "This can't be undone.",
  "icon.title": "Icon for “{title}”",
  "icon.usingCustom": "Using a custom image.",
  "icon.usingFavicon": "Using the site's favicon.",
  "icon.choose": "Choose image…",
  "icon.reset": "Reset to favicon",
  "icon.refresh": "Refresh favicon",
  "icon.tooLarge": "Choose an image file up to 5 MB",
  "icon.unreadable": "This image could not be read",

  "search.placeholder": "Search bookmarks by name or URL",
  "search.noResults": "No bookmarks found",
  "search.folder": "Folder",

  "settings.title": "Settings",
  "settings.close": "Close settings",
  "settings.group.favorites": "Favorites",
  "settings.group.appearance": "Appearance",
  "settings.group.general": "General",
  "settings.nav.layout": "Layout",
  "settings.nav.icons": "Icons",
  "settings.nav.dock": "Dock",
  "settings.nav.theme": "Theme",
  "settings.nav.background": "Background",
  "settings.nav.search": "Search",
  "settings.nav.language": "Language",
  "settings.nav.backup": "Backup & Restore",
  "settings.px": "{value} px",

  "layout.maxColumns": "Max number of columns",
  "layout.columnGap": "Column gap",
  "layout.rowGap": "Row gap",
  "layout.hint": "Changes apply instantly to every open New Tab page.",

  "icons.size": "Size",
  "icons.small": "Small",
  "icons.medium": "Medium",
  "icons.large": "Large",
  "icons.folders": "Folders",
  "icons.preview": "Preview folder contents",
  "icons.grid3": "Grid 3x3",
  "icons.grid2": "Grid 2x2",
  "icons.background": "Background",
  "icons.opacity": "Opacity",
  "icons.cache": "Cache",
  "icons.clearCache": "Clear cache",
  "icons.cacheHint": "Forget remembered tile colors and favicons so they are detected again.",
  "icons.cacheCleared": "Cache cleared",
  "icons.favicons": "Site icons",
  "icons.fetchOnline": "Fetch missing favicons online",
  "icons.fetchOnlineHint":
    "For sites this browser has no icon for, ask a public favicon service (Google, then DuckDuckGo) once and remember the result. Only the site's domain is sent; local and private addresses never leave the browser.",

  "dock.show": "Show dock",
  "dock.folder": "Folder",
  "dock.doubleClick": "Double-click on dock opens folder",
  "dock.background": "Background",
  "dock.fromTheme": "From theme",
  "dock.color": "Color",
  "dock.opacity": "Opacity",

  "theme.gallery": "Theme",
  "theme.reset": "Reset background",
  "theme.resetHint": "Use the theme's own background and turn off the filter.",
  "theme.name.default-white": "Default White",
  "theme.name.default-dark": "Default Dark",
  "theme.name.graphite": "Graphite",
  "theme.name.midnight": "Midnight",
  "theme.name.ocean": "Ocean",
  "theme.name.forest": "Forest",
  "theme.name.sunset": "Sunset",
  "theme.name.lavender": "Lavender",
  "theme.name.mint": "Mint",

  "background.source": "Background",
  "background.fromTheme": "From theme",
  "background.fromFile": "From file",
  "background.color": "Color",
  "background.chooseFile": "Choose image…",
  "background.noFile": "No file selected",
  "background.fileError": "Choose an image file up to 20 MB",
  "background.filter": "Filter",
  "background.filterActive": "Filter active",
  "background.filterColor": "Color",
  "background.filterOpacity": "Opacity",
  "background.blendMode": "Blend mode",
  "background.image": "Image",
  "background.text": "Text",
  "background.textColor": "Text color",
  "background.text.theme": "From theme",
  "background.text.light": "Light",
  "background.text.dark": "Dark",
  "background.textHint":
    "Labels, the top bar, and the dock use the theme's text color. Pick Light or Dark if a wallpaper makes them hard to read.",
  "blend.normal": "Normal",
  "blend.multiply": "Multiply",
  "blend.screen": "Screen",
  "blend.overlay": "Overlay",
  "blend.darken": "Darken",
  "blend.lighten": "Lighten",

  "searchSettings.enabled": "Enable bookmark search",
  "searchSettings.openInNewTab": "Open search results in a new tab",

  "language.label": "Interface language",
  "language.auto": "Automatic ({language})",

  "backup.backup": "Backup",
  "backup.backupHint": "Download settings, the wallpaper, and custom icons as a JSON file.",
  "backup.restore": "Restore",
  "backup.restoreHint": "Replace current settings, wallpaper, and custom icons with a backup file.",
  "backup.restored": "Backup restored",
  "backup.saved": "Backup downloaded",
  "backup.errorJson": "This file is not valid JSON.",
  "backup.errorFormat": "This file is not a Tessera backup ({detail}).",

  "popup.openNewTab": "Open New Tab",
  "popup.bookmarkTab": "Bookmark current tab",
  "popup.settings": "Settings",
  "popup.folder": "Folder",
  "popup.name": "Name",
  "popup.save": "Save",
  "popup.cancel": "Cancel",
  "popup.saved": "Saved to “{folder}”",
  "popup.noTab": "This tab can't be bookmarked",
} satisfies Record<string, Message>;

export type MessageKey = keyof typeof en;

export const ru: Record<MessageKey, Message> = {
  "app.searchBookmarks": "Поиск по закладкам",
  "app.rootFolders": "Папки закладок",
  "app.breadcrumb": "Путь",
  "app.emptyFolder": "Эта папка пуста",
  "app.dockEmpty": "Папка дока «{title}» пуста",
  "app.dockHint": "Двойной щелчок откроет «{title}»",

  "menu.search": "Поиск",
  "menu.searchEllipsis": "Поиск…",
  "menu.addBookmark": "Добавить закладку",
  "menu.addFolder": "Добавить папку",
  "menu.bookmarkManager": "Диспетчер закладок",
  "menu.paste": "Вставить",
  "menu.settings": "Настройки",
  "menu.openNewTab": "Открыть в новой вкладке",
  "menu.openNewWindow": "Открыть в новом окне",
  "menu.openIncognito": "Открыть в режиме инкогнито",
  "menu.openAll": "Открыть все закладки",
  "menu.openAllWindow": "Открыть все в новом окне",
  "menu.openAllIncognito": "Открыть все в режиме инкогнито",
  "menu.cut": "Вырезать",
  "menu.copy": "Копировать",
  "menu.edit": "Изменить…",
  "menu.delete": "Удалить…",
  "menu.icon": "Иконка…",

  "dialog.cancel": "Отмена",
  "dialog.save": "Сохранить",
  "dialog.add": "Добавить",
  "dialog.done": "Готово",
  "dialog.delete": "Удалить",
  "dialog.name": "Название",
  "dialog.url": "Адрес",
  "bookmark.addTitle": "Новая закладка",
  "bookmark.editTitle": "Изменить закладку",
  "bookmark.namePlaceholder": "Название закладки",
  "bookmark.invalidUrl": "Введите корректный адрес",
  "folder.addTitle": "Новая папка",
  "folder.renameTitle": "Переименовать папку",
  "folder.defaultName": "Новая папка",
  "folder.nameRequired": "Введите название папки",
  "delete.titleOne": "Удалить «{title}»?",
  "delete.titleMany": (p) =>
    `Удалить ${p.count} ${ruPlural(Number(p.count), "элемент", "элемента", "элементов")}?`,
  "delete.more": (p) => `…и ещё ${p.count}`,
  "delete.nested": (p) =>
    `Вместе ${Number(p.folders) === 1 ? "с папкой" : "с папками"} будет удалено ${p.count} ${ruPlural(
      Number(p.count),
      "закладка",
      "закладки",
      "закладок",
    )}. `,
  "delete.irreversible": "Это действие нельзя отменить.",
  "icon.title": "Иконка для «{title}»",
  "icon.usingCustom": "Используется своя картинка.",
  "icon.usingFavicon": "Используется фавиконка сайта.",
  "icon.choose": "Выбрать картинку…",
  "icon.reset": "Вернуть фавиконку",
  "icon.refresh": "Обновить фавиконку",
  "icon.tooLarge": "Выберите картинку размером до 5 МБ",
  "icon.unreadable": "Не удалось прочитать картинку",

  "search.placeholder": "Поиск закладок по названию или адресу",
  "search.noResults": "Ничего не найдено",
  "search.folder": "Папка",

  "settings.title": "Настройки",
  "settings.close": "Закрыть настройки",
  "settings.group.favorites": "Закладки",
  "settings.group.appearance": "Оформление",
  "settings.group.general": "Общие",
  "settings.nav.layout": "Сетка",
  "settings.nav.icons": "Иконки",
  "settings.nav.dock": "Док",
  "settings.nav.theme": "Тема",
  "settings.nav.background": "Фон",
  "settings.nav.search": "Поиск",
  "settings.nav.language": "Язык",
  "settings.nav.backup": "Резервная копия",
  "settings.px": "{value} пикс.",

  "layout.maxColumns": "Максимум колонок",
  "layout.columnGap": "Отступ между колонками",
  "layout.rowGap": "Отступ между рядами",
  "layout.hint": "Изменения сразу видны на всех открытых новых вкладках.",

  "icons.size": "Размер",
  "icons.small": "Маленький",
  "icons.medium": "Средний",
  "icons.large": "Большой",
  "icons.folders": "Папки",
  "icons.preview": "Показывать содержимое папок",
  "icons.grid3": "Сетка 3×3",
  "icons.grid2": "Сетка 2×2",
  "icons.background": "Фон",
  "icons.opacity": "Непрозрачность",
  "icons.cache": "Кэш",
  "icons.clearCache": "Очистить кэш",
  "icons.cacheHint": "Забыть сохранённые цвета плиток и фавиконки, чтобы определить их заново.",
  "icons.cacheCleared": "Кэш очищен",
  "icons.favicons": "Иконки сайтов",
  "icons.fetchOnline": "Подгружать недостающие иконки из сети",
  "icons.fetchOnlineHint":
    "Если у браузера нет иконки сайта, один раз запросить её у публичного сервиса (Google, затем DuckDuckGo) и запомнить. Передаётся только домен; локальные и приватные адреса не покидают браузер.",

  "dock.show": "Показывать док",
  "dock.folder": "Папка",
  "dock.doubleClick": "Двойной щелчок по доку открывает папку",
  "dock.background": "Фон",
  "dock.fromTheme": "Из темы",
  "dock.color": "Цвет",
  "dock.opacity": "Непрозрачность",

  "theme.gallery": "Тема",
  "theme.reset": "Сбросить фон",
  "theme.resetHint": "Вернуть фон из темы и выключить фильтр.",
  "theme.name.default-white": "Белая",
  "theme.name.default-dark": "Тёмная",
  "theme.name.graphite": "Графит",
  "theme.name.midnight": "Полночь",
  "theme.name.ocean": "Океан",
  "theme.name.forest": "Лес",
  "theme.name.sunset": "Закат",
  "theme.name.lavender": "Лаванда",
  "theme.name.mint": "Мята",

  "background.source": "Фон",
  "background.fromTheme": "Из темы",
  "background.fromFile": "Из файла",
  "background.color": "Цвет",
  "background.chooseFile": "Выбрать картинку…",
  "background.noFile": "Файл не выбран",
  "background.fileError": "Выберите картинку размером до 20 МБ",
  "background.filter": "Фильтр",
  "background.filterActive": "Включить фильтр",
  "background.filterColor": "Цвет",
  "background.filterOpacity": "Непрозрачность",
  "background.blendMode": "Режим наложения",
  "background.image": "Картинка",
  "background.text": "Текст",
  "background.textColor": "Цвет текста",
  "background.text.theme": "Из темы",
  "background.text.light": "Светлый",
  "background.text.dark": "Тёмный",
  "background.textHint":
    "Подписи, верхняя панель и док берут цвет текста из темы. Если на обоях его плохо видно, выберите «Светлый» или «Тёмный».",
  "blend.normal": "Обычный",
  "blend.multiply": "Умножение",
  "blend.screen": "Экран",
  "blend.overlay": "Перекрытие",
  "blend.darken": "Затемнение",
  "blend.lighten": "Осветление",

  "searchSettings.enabled": "Включить поиск по закладкам",
  "searchSettings.openInNewTab": "Открывать результаты в новой вкладке",

  "language.label": "Язык интерфейса",
  "language.auto": "Автоматически ({language})",

  "backup.backup": "Сохранить копию",
  "backup.backupHint": "Скачать настройки, обои и свои иконки одним JSON-файлом.",
  "backup.restore": "Восстановить",
  "backup.restoreHint": "Заменить текущие настройки, обои и свои иконки данными из файла копии.",
  "backup.restored": "Копия восстановлена",
  "backup.saved": "Копия скачана",
  "backup.errorJson": "Файл не является корректным JSON.",
  "backup.errorFormat": "Это не резервная копия Tessera ({detail}).",

  "popup.openNewTab": "Открыть новую вкладку",
  "popup.bookmarkTab": "Добавить вкладку в закладки",
  "popup.settings": "Настройки",
  "popup.folder": "Папка",
  "popup.name": "Название",
  "popup.save": "Сохранить",
  "popup.cancel": "Отмена",
  "popup.saved": "Сохранено в «{folder}»",
  "popup.noTab": "Эту вкладку нельзя добавить в закладки",
};

const DICTIONARIES: Record<Locale, Record<MessageKey, Message>> = { en, ru };

export const LANGUAGE_NAMES: Record<Locale, string> = { en: "English", ru: "Русский" };

export function resolveLocale(preference: LanguagePreference, uiLanguage: string): Locale {
  if (preference !== "auto") return preference;
  return uiLanguage.toLowerCase().startsWith("ru") ? "ru" : "en";
}

export type Translate = (key: MessageKey, params?: Params) => string;

export function createTranslator(locale: Locale): Translate {
  const dictionary = DICTIONARIES[locale];
  return (key, params = {}) => {
    const message = dictionary[key] ?? en[key];
    if (typeof message === "function") return message(params);
    return message.replace(/\{(\w+)\}/g, (match, name: string) =>
      name in params ? String(params[name]) : match,
    );
  };
}
