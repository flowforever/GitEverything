# Real published portable AppImage runtime, no test bridge or app rebuild.
FROM fedora:44
RUN dnf -y -q install mesa-dri-drivers mesa-libEGL mesa-libGL libglvnd-egl libglvnd-glx \
    libglvnd-gles gtk3 xorg-x11-server-Xvfb dbus-daemon procps-ng \
    openbox xdotool xclip ImageMagick tesseract tesseract-langpack-eng git python3 util-linux openssl \
    && dnf clean all

# Optional read-only AT-SPI observer dependencies for the separate AX lanes.
ARG GE_AX_DEPS=0
# Fedora 44 no longer provides the xorg-x11-utils umbrella. Resolve the exact
# executable via DNF's file provider, then fail closed if AX imports or tools
# are missing. Never skip an unavailable dependency. Fedora 44's official
# gobject-introspection x86_64 file listing provides DBus-1.0.typelib.
RUN if [ "$GE_AX_DEPS" = "1" ]; then \
      dnf -y -q install python3-gobject-base at-spi2-core /usr/bin/xwininfo /usr/lib64/girepository-1.0/DBus-1.0.typelib && \
      command -v xwininfo && \
      test -r /usr/lib64/girepository-1.0/DBus-1.0.typelib && \
      python3 -c 'import gi; gi.require_version("Atspi", "2.0"); from gi.repository import Atspi' && \
      dnf clean all; else test "$GE_AX_DEPS" = "0"; fi
