#!/bin/bash
# ARCANA Opener: lets app.arcana.work's "Open in Finder" button open a job's Dropbox folder on this Mac.
# Installs one small app in ~/Applications that handles arcana://open?path=/Arcana Projects/... links.
# It only ever opens folders inside your Dropbox, in Finder. Nothing else.
set -e
APP="$HOME/Applications/ARCANA Opener.app"
mkdir -p "$HOME/Applications"
TMP="$(mktemp -d)"
cat > "$TMP/opener.applescript" <<'AS'
on open location theURL
	set q to my textAfter(theURL, "path=")
	if q is "" then return
	set rel to do shell script "printf '%s' " & quoted form of q & " | /usr/bin/perl -pe 's/%([0-9A-Fa-f]{2})/chr(hex($1))/ge'"
	set root to ""
	repeat with k in {"personal", "business"}
		try
			set root to do shell script "/usr/bin/plutil -extract " & k & ".path raw -o - \"$HOME/.dropbox/info.json\""
			exit repeat
		end try
	end repeat
	if root is "" then
		display dialog "Dropbox isn't set up on this Mac, so the job folder can't be found." buttons {"OK"} default button 1 with title "ARCANA Opener"
		return
	end if
	set dest to root & rel
	-- Only folders inside Dropbox, never files or apps, and no ../ tricks.
	set ok to do shell script "p=" & quoted form of dest & "; r=" & quoted form of root & "; real=$(cd \"$p\" 2>/dev/null && pwd -P) || exit 0; rr=$(cd \"$r\" && pwd -P); case \"$real\" in \"$rr\"/*) case \"$real\" in *.app|*.app/*) ;; *) echo yes;; esac;; esac"
	if ok is "yes" then
		do shell script "/usr/bin/open " & quoted form of dest
	else
		display dialog "This folder isn't on this Mac yet:" & return & rel & return & return & "Make sure Dropbox has finished syncing it." buttons {"OK"} default button 1 with title "ARCANA Opener"
	end if
end open location

on textAfter(s, m)
	set o to offset of m in s
	if o is 0 then return ""
	return text (o + (length of m)) thru -1 of s
end textAfter

on run
	display dialog "ARCANA Opener is installed. Use Open in Finder on a project in app.arcana.work." buttons {"OK"} default button 1 with title "ARCANA Opener"
end run
AS
rm -rf "$APP"
/usr/bin/osacompile -o "$APP" "$TMP/opener.applescript"
PL="$APP/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Add :CFBundleIdentifier string work.arcana.opener" "$PL" 2>/dev/null || /usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier work.arcana.opener" "$PL"
/usr/libexec/PlistBuddy -c "Add :LSUIElement bool true" "$PL" 2>/dev/null || true
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes array" "$PL"
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:0 dict" "$PL"
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:0:CFBundleURLName string ARCANA folder link" "$PL"
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes array" "$PL"
/usr/libexec/PlistBuddy -c "Add :CFBundleURLTypes:0:CFBundleURLSchemes:0 string arcana" "$PL"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$APP"
rm -rf "$TMP"
echo "Installed: $APP"
echo "Now click Open in Finder on a project in app.arcana.work. The first time, your browser asks to open ARCANA Opener: allow it."
