import { BookmarkPlus, ExternalLink, Settings } from "lucide-react";

export function PopupApp() {
  const openNewTab = () => {
    if (typeof chrome !== "undefined" && chrome.tabs) {
      void chrome.tabs.create({ url: chrome.runtime.getURL("newtab.html") });
      window.close();
    }
  };

  return (
    <div className="w-56 bg-white py-2 text-[13px] text-neutral-900">
      <button
        type="button"
        onClick={openNewTab}
        className="flex w-full cursor-pointer items-center gap-2.5 px-4 py-2 text-left hover:bg-[#f0f0f0]"
      >
        <ExternalLink className="h-4 w-4 text-neutral-600" />
        <span>Open New Tab</span>
      </button>
      <button
        type="button"
        className="flex w-full cursor-pointer items-center gap-2.5 px-4 py-2 text-left hover:bg-[#f0f0f0]"
      >
        <BookmarkPlus className="h-4 w-4 text-neutral-600" />
        <span>Bookmark current tab</span>
      </button>
      <hr className="my-1 border-neutral-200" />
      <button
        type="button"
        onClick={openNewTab}
        className="flex w-full cursor-pointer items-center gap-2.5 px-4 py-2 text-left hover:bg-[#f0f0f0]"
      >
        <Settings className="h-4 w-4 text-neutral-600" />
        <span>Settings</span>
      </button>
    </div>
  );
}
