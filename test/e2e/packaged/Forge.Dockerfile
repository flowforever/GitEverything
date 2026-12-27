# Real published portable AppImage runtime, no test bridge or app rebuild.
FROM fedora:44
RUN dnf -y -q install mesa-dri-drivers mesa-libEGL mesa-libGL libglvnd-egl libglvnd-glx \
    libglvnd-gles gtk3 xorg-x11-server-Xvfb dbus-daemon procps-ng \
    openbox xdotool ImageMagick tesseract tesseract-langpack-eng git python3 util-linux nodejs openssl \
    && dnf clean all
