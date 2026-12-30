"""Exact hosted Linux prerequisite preparation only, derived from actual #380 producer.
This module has no CLI and grants no scenario, workflow, or native launch authority.
Call only after independently reviewed exact source/event/ref/artifact scope.
"""
import hashlib,json,os,re,stat,subprocess
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent
PRODUCER_ROSTER_SHA="b133a57fc05f3a9f4e93ac9ec797a50f75072690ac4c6e2554ec3a2d48898156"
DIRECT_PINS=json.loads(r'''{"libwebkit2gtk-4.1-dev:amd64":"2.52.6-0ubuntu0.24.04.2","libayatana-appindicator3-dev:amd64":"0.5.93-1build3","librsvg2-dev:amd64":"2.58.0+dfsg-1ubuntu0.1","build-essential:amd64":"12.10ubuntu1","libssl-dev:amd64":"3.0.13-0ubuntu3.18","file:amd64":"1:5.45-3build1","libgles2:amd64":"1.7.0-1build1","webkit2gtk-driver:amd64":"2.52.6-0ubuntu0.24.04.2","xvfb:amd64":"2:21.1.12-1ubuntu1.9","xauth:amd64":"1:1.1.2-1build1","dbus-x11:amd64":"1.14.10-4ubuntu4.2","xdotool:amd64":"1:3.20160805.1-5build1","at-spi2-core:amd64":"2.52.0-1build1","python3-pyatspi:all":"2.46.1-1","imagemagick:amd64":"8:6.9.12.98+dfsg1-5.2build2","openbox:amd64":"3.6.1-12build5","xclip:amd64":"0.13-3","x11-utils:amd64":"7.7+6build2","tesseract-ocr:amd64":"5.3.4-1build5"}''')
OS_SHA="87458b3b1f1ca0e5c693ade771de7007c3783bdc692fa6b39eb6414bf2af2763"
PRODUCER_JOB=162964867330
PRODUCER_LOG_SHA="52f0fb507974e3f76e412e0fbc2a5852e1f519c9422352114757ad498e74dd88"
DIRECT_NAMES=("libwebkit2gtk-4.1-dev","libayatana-appindicator3-dev","librsvg2-dev","build-essential","libssl-dev","file","libgles2","webkit2gtk-driver","xvfb","xauth","dbus-x11","xdotool","at-spi2-core","python3-pyatspi","imagemagick","openbox","xclip","x11-utils","tesseract-ocr")
# Exact 269 actual Unpacking records, with architecture and target version
# independently joined to the digest-identical complete producer roster.
TRANSITIONS=json.loads(r'''{"bsdutils:amd64":["1:2.39.3-9ubuntu6.6","1:2.39.3-9ubuntu6.7"],"util-linux:amd64":["2.39.3-9ubuntu6.6","2.39.3-9ubuntu6.7"],"mount:amd64":["2.39.3-9ubuntu6.6","2.39.3-9ubuntu6.7"],"libsmartcols1:amd64":["2.39.3-9ubuntu6.6","2.39.3-9ubuntu6.7"],"libuuid1:amd64":["2.39.3-9ubuntu6.6","2.39.3-9ubuntu6.7"],"uuid-runtime:amd64":["2.39.3-9ubuntu6.6","2.39.3-9ubuntu6.7"],"fonts-droid-fallback:all":[null,"1:6.0.1r16-1.1build1"],"poppler-data:all":[null,"0.4.12-1"],"libblkid1:amd64":["2.39.3-9ubuntu6.6","2.39.3-9ubuntu6.7"],"libmount1:amd64":["2.39.3-9ubuntu6.6","2.39.3-9ubuntu6.7"],"libssl-dev:amd64":["3.0.13-0ubuntu3.16","3.0.13-0ubuntu3.18"],"libssl3t64:amd64":["3.0.13-0ubuntu3.16","3.0.13-0ubuntu3.18"],"dbus-system-bus-common:all":["1.14.10-4ubuntu4.1","1.14.10-4ubuntu4.2"],"dbus-session-bus-common:all":["1.14.10-4ubuntu4.1","1.14.10-4ubuntu4.2"],"dbus-user-session:amd64":["1.14.10-4ubuntu4.1","1.14.10-4ubuntu4.2"],"dbus-daemon:amd64":["1.14.10-4ubuntu4.1","1.14.10-4ubuntu4.2"],"dbus-bin:amd64":["1.14.10-4ubuntu4.1","1.14.10-4ubuntu4.2"],"dbus:amd64":["1.14.10-4ubuntu4.1","1.14.10-4ubuntu4.2"],"libdbus-1-3:amd64":["1.14.10-4ubuntu4.1","1.14.10-4ubuntu4.2"],"eject:amd64":["2.39.3-9ubuntu6.6","2.39.3-9ubuntu6.7"],"libfdisk1:amd64":["2.39.3-9ubuntu6.6","2.39.3-9ubuntu6.7"],"openssl:amd64":["3.0.13-0ubuntu3.16","3.0.13-0ubuntu3.18"],"bsdextrautils:amd64":["2.39.3-9ubuntu6.6","2.39.3-9ubuntu6.7"],"libnghttp2-14:amd64":["1.59.0-1ubuntu0.4","1.59.0-1ubuntu0.5"],"session-migration:amd64":[null,"0.3.9build1"],"gsettings-desktop-schemas:all":[null,"46.1-0ubuntu1"],"at-spi2-core:amd64":[null,"2.52.0-1build1"],"bubblewrap:amd64":[null,"0.9.0-1ubuntu0.3"],"build-essential:amd64":[null,"12.10ubuntu1"],"bzip2-doc:all":[null,"1.0.8-5.1ubuntu0.1"],"dbus-x11:amd64":[null,"1.14.10-4ubuntu4.2"],"fdisk:amd64":["2.39.3-9ubuntu6.6","2.39.3-9ubuntu6.7"],"fonts-noto-mono:all":[null,"20201225-2"],"xfonts-encodings:all":[null,"1:1.0.5-0ubuntu2"],"xfonts-utils:amd64":[null,"1:7.7+6build3"],"fonts-urw-base35:all":[null,"20200910-8"],"libgs-common:all":[null,"10.02.1~dfsg1-0ubuntu7.10"],"libgs10-common:all":[null,"10.02.1~dfsg1-0ubuntu7.10"],"libidn12:amd64":[null,"1.42-1ubuntu0.1"],"libijs-0.35:amd64":[null,"0.35-15.1build1"],"libjbig2dec0:amd64":[null,"0.20-1ubuntu0.24.04.1"],"libpaper1:amd64":[null,"1.1.29build1"],"libtiff6:amd64":["4.5.1+git230720-4ubuntu2.6","4.5.1+git230720-4ubuntu2.7"],"libgs10:amd64":[null,"10.02.1~dfsg1-0ubuntu7.10"],"ghostscript:amd64":[null,"10.02.1~dfsg1-0ubuntu7.10"],"gir1.2-atk-1.0:amd64":[null,"2.52.0-1build1"],"gir1.2-freedesktop:amd64":[null,"1.80.1-1"],"gir1.2-atspi-2.0:amd64":[null,"2.52.0-1build1"],"libgdk-pixbuf2.0-common:all":["2.42.10+dfsg-3ubuntu3.3","2.42.10+dfsg-3ubuntu3.4"],"libgdk-pixbuf-2.0-0:amd64":["2.42.10+dfsg-3ubuntu3.3","2.42.10+dfsg-3ubuntu3.4"],"gir1.2-gdkpixbuf-2.0:amd64":[null,"2.42.10+dfsg-3ubuntu3.4"],"libharfbuzz0b:amd64":["8.3.0-2build2","8.3.0-2ubuntu0.1"],"libharfbuzz-gobject0:amd64":[null,"8.3.0-2ubuntu0.1"],"gir1.2-harfbuzz-0.0:amd64":[null,"8.3.0-2ubuntu0.1"],"libpangocairo-1.0-0:amd64":["1.52.1+ds-1build1","1.52.1+ds-1ubuntu0.24.04.1"],"libpangoft2-1.0-0:amd64":["1.52.1+ds-1build1","1.52.1+ds-1ubuntu0.24.04.1"],"libpango-1.0-0:amd64":["1.52.1+ds-1build1","1.52.1+ds-1ubuntu0.24.04.1"],"libpangoxft-1.0-0:amd64":[null,"1.52.1+ds-1ubuntu0.24.04.1"],"gir1.2-pango-1.0:amd64":[null,"1.52.1+ds-1ubuntu0.24.04.1"],"gir1.2-gtk-3.0:amd64":[null,"3.24.41-4ubuntu1.3"],"libayatana-ido3-0.4-0:amd64":[null,"0.10.1-1build2"],"libayatana-indicator3-7:amd64":[null,"0.9.4-1build1"],"libayatana-appindicator3-1:amd64":[null,"0.5.93-1build3"],"gir1.2-ayatanaappindicator3-0.1:amd64":[null,"0.5.93-1build3"],"gir1.2-ayatanaido3-0.4:amd64":[null,"0.10.1-1build2"],"gir1.2-dbusmenu-glib-0.4:amd64":[null,"18.10.20180917~bzr492+repack1-3.1ubuntu5"],"gir1.2-glib-2.0-dev:amd64":[null,"2.80.0-6ubuntu3.10"],"gir1.2-freedesktop-dev:amd64":[null,"1.80.1-1"],"libjavascriptcoregtk-4.1-0:amd64":[null,"2.52.6-0ubuntu0.24.04.2"],"gir1.2-javascriptcoregtk-4.1:amd64":[null,"2.52.6-0ubuntu0.24.04.2"],"librsvg2-2:amd64":[null,"2.58.0+dfsg-1ubuntu0.1"],"gir1.2-rsvg-2.0:amd64":[null,"2.58.0+dfsg-1ubuntu0.1"],"libproxy1v5:amd64":[null,"0.5.4-4build1"],"glib-networking-common:all":[null,"2.80.0-1build1"],"glib-networking-services:amd64":[null,"2.80.0-1build1"],"glib-networking:amd64":[null,"2.80.0-1build1"],"libsoup-3.0-common:all":[null,"3.4.4-5ubuntu0.11"],"libsoup-3.0-0:amd64":[null,"3.4.4-5ubuntu0.11"],"gir1.2-soup-3.0:amd64":[null,"3.4.4-5ubuntu0.11"],"libcdparanoia0:amd64":[null,"3.10.2+debian-14build3"],"liborc-0.4-0t64:amd64":[null,"1:0.4.38-1ubuntu0.1"],"libgstreamer-plugins-base1.0-0:amd64":[null,"1.24.2-1ubuntu0.9"],"libopus0:amd64":[null,"1.4-1build1"],"libtheora0:amd64":[null,"1.1.1+dfsg.1-16.1build3"],"libvisual-0.4-0:amd64":[null,"0.4.2-2build1"],"libvorbisenc2:amd64":[null,"1.3.7-1build3"],"gstreamer1.0-plugins-base:amd64":[null,"1.24.2-1ubuntu0.9"],"libaa1:amd64":[null,"1.4p5-51.1"],"libraw1394-11:amd64":[null,"2.1.2-2build3"],"libavc1394-0:amd64":[null,"0.5.4-5build3"],"libcaca0:amd64":[null,"0.99.beta20-4ubuntu0.3"],"libdv4t64:amd64":[null,"1.0.0-17.1build1"],"libflac12t64:amd64":[null,"1.4.3+ds-2.1ubuntu2"],"libgstreamer-plugins-good1.0-0:amd64":[null,"1.24.2-1ubuntu1.11"],"libiec61883-0:amd64":[null,"1.2.0-6build1"],"libmp3lame0:amd64":[null,"3.100-6build1"],"libmpg123-0t64:amd64":[null,"1.32.5-1ubuntu1.1"],"libasyncns0:amd64":[null,"0.8-6build4"],"libsndfile1:amd64":[null,"1.2.2-1ubuntu5.24.04.3"],"libpulse0:amd64":[null,"1:16.1+dfsg1-2ubuntu10.1"],"libspeex1:amd64":[null,"1.2.1-2ubuntu2.24.04.2"],"libshout3:amd64":[null,"2.4.6-1build2"],"libtag1v5-vanilla:amd64":[null,"1.13.1-1ubuntu0.1"],"libtag1v5:amd64":[null,"1.13.1-1ubuntu0.1"],"libtwolame0:amd64":[null,"0.4.0-2build3"],"libv4lconvert0t64:amd64":[null,"1.26.1-4build3"],"libv4l-0t64:amd64":[null,"1.26.1-4build3"],"libvpx9:amd64":[null,"1.14.0-1ubuntu2.3"],"libwavpack1:amd64":[null,"5.6.0-1build1"],"gstreamer1.0-plugins-good:amd64":[null,"1.24.2-1ubuntu1.11"],"libgles2:amd64":[null,"1.7.0-1build1"],"xdg-dbus-proxy:amd64":[null,"0.1.5-1ubuntu0.3"],"libegl-mesa0:amd64":[null,"25.2.8-0ubuntu0.24.04.5"],"libegl1:amd64":[null,"1.7.0-1build1"],"libgstreamer-gl1.0-0:amd64":[null,"1.24.2-1ubuntu0.9"],"libharfbuzz-icu0:amd64":[null,"8.3.0-2ubuntu0.1"],"libhyphen0:amd64":[null,"2.8.8-7build3"],"libmanette-0.2-0:amd64":[null,"0.2.7-1build2"],"libsecret-common:all":[null,"0.21.4-1build3"],"libsecret-1-0:amd64":[null,"0.21.4-1build3"],"libwayland-server0:amd64":[null,"1.22.0-2.1build1"],"libwebkit2gtk-4.1-0:amd64":[null,"2.52.6-0ubuntu0.24.04.2"],"gir1.2-webkit2-4.1:amd64":[null,"2.52.6-0ubuntu0.24.04.2"],"libgraphene-1.0-0:amd64":[null,"1.10.8-3build2"],"gstreamer1.0-gl:amd64":[null,"1.24.2-1ubuntu0.9"],"libxi6:amd64":["2:1.8.1-1ubuntu0.1","2:1.8.1-1ubuntu0.2"],"libxv1:amd64":[null,"2:1.0.11-1.1build1"],"gstreamer1.0-x:amd64":[null,"1.24.2-1ubuntu0.9"],"imagemagick-6.q16:amd64":[null,"8:6.9.12.98+dfsg1-5.2build2"],"imagemagick:amd64":[null,"8:6.9.12.98+dfsg1-5.2build2"],"libatk-adaptor:amd64":[null,"2.52.0-1build1"],"libglib2.0-dev-bin:amd64":[null,"2.80.0-6ubuntu3.10"],"uuid-dev:amd64":[null,"2.39.3-9ubuntu6.7"],"libblkid-dev:amd64":[null,"2.39.3-9ubuntu6.7"],"libsepol-dev:amd64":[null,"3.5-2build1"],"libselinux1-dev:amd64":[null,"3.5-2ubuntu2.1"],"libmount-dev:amd64":[null,"2.39.3-9ubuntu6.7"],"libgirepository-2.0-0:amd64":[null,"2.80.0-6ubuntu3.10"],"libglib2.0-dev:amd64":[null,"2.80.0-6ubuntu3.10"],"libatk1.0-dev:amd64":[null,"2.52.0-1build1"],"libdbus-1-dev:amd64":[null,"1.14.10-4ubuntu4.2"],"xorg-sgml-doctools:all":[null,"1:1.11-1.1"],"x11proto-dev:all":[null,"2023.2-1"],"libxau-dev:amd64":[null,"1:1.0.9-1build6"],"libxdmcp-dev:amd64":[null,"1:1.1.3-0ubuntu6"],"xtrans-dev:all":[null,"1.4.0-1"],"libpthread-stubs0-dev:amd64":[null,"0.4-1build3"],"libxcb1-dev:amd64":[null,"1.15-1ubuntu2"],"libx11-dev:amd64":[null,"2:1.8.7-1ubuntu0.1"],"libxext-dev:amd64":[null,"2:1.3.4-1build2"],"libxfixes-dev:amd64":[null,"1:6.0.0-2build1"],"libxi-dev:amd64":[null,"2:1.8.1-1ubuntu0.2"],"libxtst-dev:amd64":[null,"2:1.2.3-1.1ubuntu0.1"],"libatspi2.0-dev:amd64":[null,"2.52.0-1build1"],"libatk-bridge2.0-dev:amd64":[null,"2.52.0-1build1"],"libcairo-script-interpreter2:amd64":[null,"1.18.0-3build1"],"libbrotli-dev:amd64":[null,"1.1.0-2ubuntu0.1"],"libbz2-dev:amd64":[null,"1.0.8-5.1ubuntu0.1"],"libpng-dev:amd64":[null,"1.6.43-5ubuntu0.7"],"libfreetype-dev:amd64":[null,"2.13.2+dfsg-1ubuntu0.2"],"libfontconfig-dev:amd64":[null,"2.15.0-1.1ubuntu2"],"libpixman-1-dev:amd64":[null,"0.42.2-1build1"],"libice-dev:amd64":[null,"2:1.0.10-1build3"],"libsm-dev:amd64":[null,"2:1.2.3-1build3"],"libxcb-render0-dev:amd64":[null,"1.15-1ubuntu2"],"libxcb-shm0-dev:amd64":[null,"1.15-1ubuntu2"],"libxrender-dev:amd64":[null,"1:0.9.10-1.1ubuntu0.1"],"libcairo2-dev:amd64":[null,"1.18.0-3build1"],"libglx-dev:amd64":[null,"1.7.0-1build1"],"libgl-dev:amd64":[null,"1.7.0-1build1"],"libegl-dev:amd64":[null,"1.7.0-1build1"],"libglvnd-core-dev:amd64":[null,"1.7.0-1build1"],"libgles1:amd64":[null,"1.7.0-1build1"],"libgles-dev:amd64":[null,"1.7.0-1build1"],"libopengl0:amd64":[null,"1.7.0-1build1"],"libopengl-dev:amd64":[null,"1.7.0-1build1"],"libglvnd-dev:amd64":[null,"1.7.0-1build1"],"libegl1-mesa-dev:amd64":[null,"25.2.8-0ubuntu0.24.04.5"],"libepoxy-dev:amd64":[null,"1.5.10-1build1"],"libfribidi-dev:amd64":[null,"1.0.13-3build1"],"libgdk-pixbuf2.0-bin:amd64":[null,"2.42.10+dfsg-3ubuntu3.4"],"libjpeg-turbo8-dev:amd64":[null,"2.1.5-2ubuntu2"],"libjpeg8-dev:amd64":[null,"8c-2ubuntu11"],"libjpeg-dev:amd64":[null,"8c-2ubuntu11"],"libjbig-dev:amd64":[null,"2.1-6.1ubuntu2"],"liblzma-dev:amd64":[null,"5.6.1+really5.4.5-1ubuntu0.4"],"libwebpdecoder3:amd64":[null,"1.3.2-0.4build3"],"libsharpyuv-dev:amd64":[null,"1.3.2-0.4build3"],"libwebp-dev:amd64":[null,"1.3.2-0.4build3"],"libtiffxx6:amd64":[null,"4.5.1+git230720-4ubuntu2.7"],"libdeflate-dev:amd64":[null,"1.19-1build1.1"],"liblerc-dev:amd64":[null,"4.0.0+ds-4ubuntu2"],"libtiff-dev:amd64":[null,"4.5.1+git230720-4ubuntu2.7"],"libgdk-pixbuf-2.0-dev:amd64":[null,"2.42.10+dfsg-3ubuntu3.4"],"libharfbuzz-subset0:amd64":[null,"8.3.0-2ubuntu0.1"],"libharfbuzz-cairo0:amd64":[null,"8.3.0-2ubuntu0.1"],"libgraphite2-dev:amd64":[null,"1.3.14-2ubuntu0.24.04.1"],"libharfbuzz-dev:amd64":[null,"8.3.0-2ubuntu0.1"],"libdatrie-dev:amd64":[null,"0.2.13-3build1"],"libthai-dev:amd64":[null,"0.1.29-2build1"],"libxft-dev:amd64":[null,"2.3.6-1build1"],"pango1.0-tools:amd64":[null,"1.52.1+ds-1ubuntu0.24.04.1"],"libpango1.0-dev:amd64":[null,"1.52.1+ds-1ubuntu0.24.04.1"],"libwayland-bin:amd64":[null,"1.22.0-2.1build1"],"libwayland-dev:amd64":[null,"1.22.0-2.1build1"],"libxcomposite-dev:amd64":[null,"1:0.4.5-1build3"],"libxcursor-dev:amd64":[null,"1:1.2.1-1build1"],"libxdamage-dev:amd64":[null,"1:1.1.6-1build1"],"libxinerama-dev:amd64":[null,"2:1.1.4-3build1"],"libxkbcommon-dev:amd64":[null,"1.6.0-1build1"],"libxrandr-dev:amd64":[null,"2:1.5.2-2build1"],"wayland-protocols:all":[null,"1.45-1~ubuntu0.24.04.2"],"libgtk-3-dev:amd64":[null,"3.24.41-4ubuntu1.3"],"libayatana-ido3-dev:amd64":[null,"0.10.1-1build2"],"libayatana-indicator3-dev:amd64":[null,"0.9.4-1build1"],"libdbusmenu-glib-dev:amd64":[null,"18.10.20180917~bzr492+repack1-3.1ubuntu5"],"libayatana-appindicator3-dev:amd64":[null,"0.5.93-1build3"],"libdjvulibre-text:all":[null,"3.5.28-2ubuntu0.24.04.3"],"libdjvulibre21:amd64":[null,"3.5.28-2ubuntu0.24.04.3"],"libgif7:amd64":[null,"5.2.2-1ubuntu1.2"],"libhwy1t64:amd64":[null,"1.0.7-8.1build1"],"libid3tag0:amd64":[null,"0.15.1b-14build1"],"libimath-3-1-29t64:amd64":[null,"3.1.9-3.1ubuntu2"],"libjxl0.7:amd64":[null,"0.7.0-10.2ubuntu6.1"],"libspectre1:amd64":[null,"0.2.12-1build2"],"libimlib2t64:amd64":[null,"1.12.1-1.1build2"],"libjavascriptcoregtk-4.1-dev:amd64":[null,"2.52.6-0ubuntu0.24.04.2"],"libjxr0t64:amd64":[null,"1.2~git20170615.f752187-5.1ubuntu2"],"libjxr-tools:amd64":[null,"1.2~git20170615.f752187-5.1ubuntu2"],"liblept5:amd64":[null,"1.82.0-3build4"],"libopenexr-3-1-30:amd64":[null,"3.1.5-5.1build3"],"libwmflite-0.2-7:amd64":[null,"0.2.13-1.1build3"],"libmagickcore-6.q16-7-extra:amd64":[null,"8:6.9.12.98+dfsg1-5.2build2"],"libnetpbm11t64:amd64":[null,"2:11.05.02-1.1build1"],"libnghttp2-dev:amd64":[null,"1.59.0-1ubuntu0.5"],"libobt2v5:amd64":[null,"3.6.1-12build5"],"libobrender32v5:amd64":[null,"3.6.1-12build5"],"libpaper-utils:amd64":[null,"1.1.29build1"],"libwebrtc-audio-processing1:amd64":[null,"0.3.1-0ubuntu6"],"libspa-0.2-modules:amd64":[null,"1.0.5-1ubuntu3.3"],"libpipewire-0.3-0t64:amd64":[null,"1.0.5-1ubuntu3.3"],"libpipewire-0.3-common:all":[null,"1.0.5-1ubuntu3.3"],"libpng-tools:amd64":[null,"1.6.43-5ubuntu0.7"],"libpsl-dev:amd64":[null,"0.21.2-1.1build1"],"librsvg2-common:amd64":[null,"2.58.0+dfsg-1ubuntu0.1"],"librsvg2-dev:amd64":[null,"2.58.0+dfsg-1ubuntu0.1"],"libsysprof-capture-4-dev:amd64":[null,"46.0-1build1"],"libsoup-3.0-dev:amd64":[null,"3.4.4-5ubuntu0.11"],"libxcb-util1:amd64":[null,"0.4.0-1build3"],"libstartup-notification0:amd64":[null,"0.12-6build3"],"libtesseract5:amd64":[null,"5.3.4-1build5"],"libwebkit2gtk-4.1-dev:amd64":[null,"2.52.6-0ubuntu0.24.04.2"],"libxcb-shape0:amd64":[null,"1.15-1ubuntu2"],"libxxf86dga1:amd64":[null,"2:1.1.5-1build1"],"netpbm:amd64":[null,"2:11.05.02-1.1build1"],"obconf:amd64":[null,"1:2.0.4+git20150213-3build1"],"openbox:amd64":[null,"3.6.1-12build5"],"python3-pyatspi:all":[null,"2.46.1-1"],"scrot:amd64":[null,"1.10-1build2"],"tesseract-ocr-eng:all":[null,"1:4.1.0-2"],"tesseract-ocr-osd:all":[null,"1:4.1.0-2"],"tesseract-ocr:amd64":[null,"5.3.4-1build5"],"webkit2gtk-driver:amd64":[null,"2.52.6-0ubuntu0.24.04.2"],"x11-utils:amd64":[null,"7.7+6build2"],"xclip:amd64":[null,"0.13-3"],"xdg-desktop-portal:amd64":[null,"1.18.4-1ubuntu2.24.04.3"],"xdg-desktop-portal-gtk:amd64":[null,"1.15.1-1build2"],"libxdo3:amd64":[null,"1:3.20160805.1-5build1"],"xdotool:amd64":[null,"1:3.20160805.1-5build1"]}''')
TOKENLESS=("GH_TOKEN","GITHUB_TOKEN","GITHUB_AUTH_TOKEN","GH_ENTERPRISE_TOKEN","GLAB_TOKEN","GITLAB_TOKEN","OPENAI_API_KEY","ANTHROPIC_API_KEY","CODEX_API_KEY","TAURI_SIGNING_PRIVATE_KEY","TAURI_SIGNING_PRIVATE_KEY_PASSWORD")
ACTION_SHAS={"actions/checkout":"3d3c42e5aac5ba805825da76410c181273ba90b1","pnpm/action-setup":"73e46992e05b19abd31f2f3c20e0e7370d762115","actions/setup-node":"949feb2413d6458794dcd2491c4babbbce0c15c1","dtolnay/rust-toolchain":"e3de266d830a87de7ef0d2a8fd0427848d6e58f1"}
def need(ok,why):
    if not ok:raise ValueError(why)
def sha(b):return hashlib.sha256(b).hexdigest()
def parse_roster(raw):
    need(type(raw) is bytes and 0<len(raw)<=2*1024*1024 and raw.endswith(b"\n"),"wrong bounded dpkg roster")
    result={}
    for line in raw.decode("ascii").splitlines():
        m=re.fullmatch(r"([a-z0-9][a-z0-9+.-]*:[a-z0-9-]+)=([A-Za-z0-9.+:~_-]+)",line)
        need(m is not None and m[1] not in result,"invalid or duplicate dpkg row")
        result[m[1]]=m[2]
    return result
def identity(s):return (s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_nlink,s.st_size,s.st_mtime_ns,s.st_ctime_ns)
def held(path,maxbytes):
    p=Path(path)
    need(p.resolve(strict=True)==p,"noncanonical source/system file")
    fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW)
    try:
        before=os.fstat(fd)
        need(stat.S_ISREG(before.st_mode) and 0<before.st_size<=maxbytes,"wrong bounded held input")
        with os.fdopen(fd,"rb",closefd=False) as f:raw=f.read(before.st_size+1)
        need(len(raw)==before.st_size and identity(before)==identity(os.fstat(fd))==identity(p.lstat()),"held input changed")
    finally:os.close(fd)
    return raw
def canonical_roster(rows):
    need(type(rows) is dict and len(rows)>0,"wrong canonical roster map")
    return "".join(k+"="+rows[k]+"\n" for k in sorted(rows,key=lambda x:tuple(x.rsplit(":",1)))).encode("ascii")
def qualify_current_host(before):
    # Distinct observed-current-host qualification, NOT producer host
    # equivalence. Only known exact package transitions may change the host.
    # Unrelated current packages are immutable across the test, not required
    # to equal the unavailable original producer roster.
    actual=parse_roster(before);need(canonical_roster(actual)==before,"noncanonical actual dpkg roster ordering/encoding")
    names=[k.rsplit(":",1)[0] for k in actual]
    need(len(names)==len(set(names)) and all(k.rsplit(":",1)[1] in ("amd64","all") for k in actual),"unexpected or ambiguous actual package architecture")
    need(len(TRANSITIONS)==269 and sum(v[0] is None for v in TRANSITIONS.values())==238 and sum(v[0] is not None for v in TRANSITIONS.values())==31,"wrong exact reviewed producer transition roster")
    expected=dict(actual)
    for name,(old,target) in TRANSITIONS.items():
        need(name.rsplit(":",1)[1] in ("amd64","all") and old!=target,"wrong reviewed transition endpoint")
        aliases=[k for k in actual if k.rsplit(":",1)[0]==name.rsplit(":",1)[0] and k!=name]
        need(not aliases,"unreviewed package architecture alias")
        current=actual.get(name)
        need(current==target or current==old,"unreviewed starting package state; no runtime changes")
        expected[name]=target
    predicted=canonical_roster(expected)
    need(len(DIRECT_PINS)==19 and all(expected.get(k)==v for k,v in DIRECT_PINS.items()),"unsupported required current package version; no mutation")
    plan=planned(expected,actual)
    need(set(plan)<=set(TRANSITIONS),"unexpected predicted transition")
    return expected,plan,predicted
def direct_args(expected):
    result=[]
    for name in DIRECT_NAMES:
        choices=[(k,v) for k,v in expected.items() if k.split(":")[0]==name]
        need(len(choices)==1,"ambiguous direct producer package")
        key,version=choices[0];arch=key.split(":")[1]
        need(arch in ("amd64","all"),"wrong direct package architecture")
        result.append((key if arch=="amd64" else name)+"="+version)
    need(len(result)==19 and len(set(result))==19,"wrong exact direct package roster")
    return result
def planned(expected,actual):
    # Either exact already prepared host, exact producer pre-state, or a
    # subset of strictly known completed transitions. No other host drift.
    need(set(actual)<=set(expected),"unreviewed extra host package; no runtime changes")
    result={}
    for name,target in expected.items():
        current=actual.get(name)
        if current==target:continue
        need(name in TRANSITIONS and TRANSITIONS[name]==[current,target],"unreviewed missing/version difference; no runtime changes")
        result[name]=[current,target]
    return result
# Exact Ubuntu apt 2.8.4ubuntu0.1 apt-pkg/algorithms.cc Describe,
# RealInstall, RealConfigure and ShortBreaks grammar. These diagnostics
# confer NO package authority: the complete typed transaction is still pinned.
PKG_TOKEN=r"[a-z0-9][a-z0-9+.-]*:[a-z0-9-]+"
PAIR=re.compile(r" \[("+PKG_TOKEN+r") on ("+PKG_TOKEN+r")\]")
SHORT_BREAKS=re.compile(r" \[((?:"+PKG_TOKEN+r" )*)\]")
MAX_SIM_ROW=65536
def simulation_row_error(reason,line):
    # Bounded categorical diagnostic only: no untrusted row text or package
    # name is emitted. The filename, host and log may contain other data.
    raw=line.encode("utf-8")
    action="Inst" if re.match(r"^Inst\b",line) else "Conf" if re.match(r"^Conf\b",line) else "other"
    return ValueError("APT simulation row rejected: "+reason+" action="+action+" bytes="+str(len(raw))+" sha256="+sha(raw)+" openBrackets="+str(line.count("["))+" closeBrackets="+str(line.count("]"))+" openParens="+str(line.count("("))+" closeParens="+str(line.count(")")))
def canonical_annotation(token,expected_roster):
    # apt 2.8.4ubuntu0.1 pkgcachegen.cc stores Architecture:all package
    # iterators under the native architecture (amd64 here), whereas
    # VerIterator::Arch() reports all for the action row. Resolve only the
    # uniquely known native alias used by FullName(false); never rewrite
    # action versions/architectures or any other architecture alias.
    if token in expected_roster:return token
    name,arch=token.rsplit(":",1)
    if arch!="amd64":return None
    choices=[k for k in expected_roster if k.rsplit(":",1)[0]==name]
    if choices==[name+":all"]:return choices[0]
    return None
def verify_simulation_suffix(suffix,action,name,expected_plan,expected_roster,processed,line):
    # RealInstall alone may emit exact [pkg:arch on pkg:arch] pairs.
    # Both identities must belong to the authenticated complete roster, at
    # least one must be part of this exact active transition set. A final
    # ShortBreaks group may contain unoperated known packages or be empty.
    if not suffix:return
    pos=0;pairs={}
    while (m:=PAIR.match(suffix,pos)) is not None:
        a,b=(canonical_annotation(k,expected_roster) for k in m.groups())
        if action!="Inst" or a is None or b is None or not (a in expected_plan or b in expected_plan):
            raise simulation_row_error("unreviewed dependency annotation",line)
        pairs[(a,b)]=pairs.get((a,b),0)+1
        if sum(pairs.values())>len(expected_roster):raise simulation_row_error("oversize dependency annotations",line)
        pos=m.end()
    if pos==len(suffix):return
    short=SHORT_BREAKS.fullmatch(suffix[pos:])
    if short is None:raise simulation_row_error("unrecognized documented suffix",line)
    tokens=[canonical_annotation(k,expected_roster) for k in short[1].split()]
    if len(tokens)>len(expected_roster) or len(tokens)!=len(set(tokens)) or any(k is None or k in processed or k==name for k in tokens):
        raise simulation_row_error("unreviewed ShortBreaks annotation",line)
def decode_simulation(raw,expected_plan,expected_roster):
    need(type(raw) is bytes and 0<len(raw)<=4*1024*1024,"wrong bounded apt simulation")
    need(set(expected_plan)<=set(expected_roster) and all(v[1]==expected_roster[k] for k,v in expected_plan.items()),"wrong active transaction context")
    # Preserve the existing exact row identity/version/architecture grammar;
    # parse only the documented suffix separately, never arbitrary suffix text.
    lines=raw.decode("utf-8").splitlines();inst={};conf={};summary=[]
    row=re.compile(r"^(Inst|Conf) ([a-z0-9][a-z0-9+.-]*(?::[a-z0-9-]+)?)(?: \[([^\]\r\n]+)\])? \(([^ ()]+) [^()\r\n]*?\[([a-z0-9-]+)\]\)([^\r\n]*)$")
    for line in lines:
        if re.match(r"^(Remv|Purg)\b",line):raise simulation_row_error("unreviewed package removal/purge",line)
        if re.match(r"^(?:E: |Err: |Fatal, conflicts violated\b|Conf Broken\b|Conf [^ ]+ broken\b)",line):
            raise simulation_row_error("fatal or broken configuration",line)
        if re.match(r"^(Inst|Conf)\b",line):
            if len(line.encode("utf-8"))>MAX_SIM_ROW:raise simulation_row_error("oversize action row",line)
            m=row.fullmatch(line)
            if m is None:raise simulation_row_error("unrecognized base action row",line)
            action,token,old,new,arch,suffix=m.groups()
            name=token if ":" in token else token+":"+arch
            if name.rsplit(":",1)[1]!=arch or name not in expected_plan or new!=expected_plan[name][1]:
                raise simulation_row_error("unreviewed package/version/architecture",line)
            verify_simulation_suffix(suffix,action,name,expected_plan,expected_roster,set(inst)|set(conf),line)
            if action=="Inst":
                if name in inst or old!=expected_plan[name][0]:raise simulation_row_error("wrong start version or duplicate",line)
                inst[name]=[old,new]
            else:
                if old is not None or name in conf:raise simulation_row_error("wrong configure row",line)
                conf[name]=new
        m=re.fullmatch(r"(\d+) upgraded, (\d+) newly installed, (\d+) to remove and \d+ not upgraded\.",line)
        if m:summary.append(tuple(map(int,m.groups())))
        need("not fully installed or removed" not in line,"initial dpkg state unfinished")
    counts=(sum(v[0] is not None for v in expected_plan.values()),sum(v[0] is None for v in expected_plan.values()),0)
    need(len(summary)==1 and summary[0]==counts and inst==expected_plan and conf=={k:v[1] for k,v in expected_plan.items()},"simulation does not equal exact reviewed remaining transition set")
    return {"upgraded":counts[0],"new":counts[1],"removed":0,"transitionCount":len(inst),"simulationSha256":sha(raw)}
def decode_actual(raw,expected_plan):
    need(type(raw) is bytes and 0<len(raw)<=4*1024*1024,"wrong bounded actual apt output")
    lines=raw.decode("utf-8").splitlines();actual={};summary=[]
    pattern=re.compile(r"^Unpacking ([a-z0-9+.-]+(?::[a-z0-9-]+)?) \(([^ ()]+)\)(?: over \(([^ ()]+)\))? \.\.\.$")
    for line in lines:
        if line.startswith("Removing ") or line.startswith("Purging "):raise ValueError("actual removal/purge refused")
        if line.startswith("Unpacking "):
            m=pattern.fullmatch(line);need(m is not None,"unrecognized actual transition line")
            token,new,old=m.groups()
            keys=[k for k,v in expected_plan.items() if v[1]==new and (k==token if ":" in token else k.split(":")[0]==token)]
            need(len(keys)==1 and keys[0] not in actual and expected_plan[keys[0]]==[old,new],"actual package transition differs from exact simulation")
            actual[keys[0]]=[old,new]
        m=re.fullmatch(r"(\d+) upgraded, (\d+) newly installed, (\d+) to remove and \d+ not upgraded\.",line)
        if m:summary.append(tuple(map(int,m.groups())))
    counts=(sum(v[0] is not None for v in expected_plan.values()),sum(v[0] is None for v in expected_plan.values()),0)
    need(len(summary)==1 and summary[0]==counts and actual==expected_plan,"actual package transaction differs from reviewed simulation")
    return {"actualAptSha256":sha(raw),"actualTransitionCount":len(actual)}
def verify_host(root):
    e=os.environ
    need(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("RUNNER_OS")=="Linux" and e.get("RUNNER_ARCH")=="X64","not hosted Linux x64")
    need(e.get("GITHUB_REPOSITORY")=="flowforever/GitEverything" and e.get("GITHUB_REPOSITORY_ID")=="1460836179" and e.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872" and e.get("GITHUB_RUN_ATTEMPT")=="1","wrong canonical repository and attempt")
    need(e.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and e.get("GITHUB_REF")=="refs/heads/test/e2e-current-linux-fresh-host-app006-app008-47b85579-lean-v3" and e.get("GITHUB_JOB")=="native" and e.get("GE_CURRENT_FORWARD_ROW") in ("app008","repo-dock") and not any(e.get(k) for k in TOKENLESS),"wrong exact setup event/row or ambient auth")
    need(root==ROOT and root.resolve(strict=True)==root and root==Path(e["GITHUB_WORKSPACE"]).resolve(strict=True),"wrong independently reviewed workspace")
    need(e.get("ImageOS")=="ubuntu24" and e.get("ImageVersion")=="20261129.29.1","different hosted image; no setup")
    need(sha(held(Path("/etc/os-release").resolve(strict=True),65536))==OS_SHA,"different OS release; no setup")
def system_program(path):
    p=Path(path);need(p.resolve(strict=True)==p,"aliased system tool")
    st=p.lstat()
    need(stat.S_ISREG(st.st_mode) and st.st_uid==0 and not st.st_mode&0o022 and os.access(p,os.X_OK),"untrusted system tool")
    return str(p)
def command(argv,timeout,quiet=False):
    e={"PATH":"/usr/bin:/bin:/usr/sbin:/sbin","LANG":"C","LC_ALL":"C","DEBIAN_FRONTEND":"noninteractive"}
    p=subprocess.run(argv,env=e,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=timeout,check=False)
    need(len(p.stdout)+len(p.stderr)<=4*1024*1024,"oversized prerequisite command output")
    need(p.returncode==0 and (not quiet or p.stderr==b""),"exact prerequisite command failed (no fallback)")
    return p.stdout
def actual_roster():
    return command([system_program("/usr/bin/dpkg-query"),"-W","-f=${Package}:${Architecture}=${Version}\\n"],30)
def dpkg_complete():
    need(command([system_program("/usr/bin/dpkg"),"--audit"],30,True)==b"","unfinished dpkg package state; no runtime changes")
def prepare_runtime(root):
    """Never runs before exact caller scope; no App/driver install, compiler or generic apt upgrade."""
    root=Path(root);verify_host(root);dpkg_complete();before=actual_roster();expected,plan,predicted=qualify_current_host(before)
    out={"producerJob":PRODUCER_JOB,"producerLogSha256":PRODUCER_LOG_SHA,"producerDpkgSha256":PRODUCER_ROSTER_SHA,"expectedDpkgSha256":sha(predicted),"initialDpkgSha256":sha(before),"predictedDpkgSha256":sha(predicted),"qualificationScope":"observed-current-host","producerRuntimeEquivalent":False,"setupOnly":True,"nativeLaunch":False,"caseAdmission":False}
    if not plan:
        need(before==predicted,"exact current row values but different actual roster bytes");dpkg_complete()
        return {**out,"qualifiedCurrentHostSetup":True,"setupNeeded":False,"finalDpkgSha256":sha(before),"transitionCount":0}
    sudo=system_program("/usr/bin/sudo");apt=system_program("/usr/bin/apt-get");args=direct_args(expected)
    # Exact update and fixed versioned direct package set only. No upgrade
    # command, removals, downgrades, extra direct packages or cargo install.
    command([sudo,"-n",apt,"update"],180)
    need(actual_roster()==before,"installed package roster changed during index update");dpkg_complete()
    simulated=command([sudo,"-n",apt,"--simulate","--no-remove","install","-y",*args],180)
    proof=decode_simulation(simulated,plan,expected)
    need(actual_roster()==before,"installed package roster changed after simulation");dpkg_complete()
    applied=command([sudo,"-n",apt,"--no-remove","install","-y",*args],600)
    actual_proof=decode_actual(applied,plan)
    after=actual_roster()
    dpkg_complete();need(after==predicted and sha(after)==sha(predicted) and parse_roster(after)==expected,"post-setup runtime roster mismatch; no App or fallback")
    return {**out,**proof,**actual_proof,"qualifiedCurrentHostSetup":True,"setupNeeded":True,"finalDpkgSha256":sha(after)}
