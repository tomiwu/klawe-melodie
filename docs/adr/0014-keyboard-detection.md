# 0014. Detect the keyboard with local contrast

Use a 320-pixel wide, mirrored green channel. Count dark runs between local brightness steps. Follow their centers through the strongest stripe and fit straight lines. Compare the gaps with all five phases of the octave pattern. The pattern gives pitch classes, not octave numbers. Two calibration presses give the absolute range.

Local ratios tolerate backlight. The fitted lines give a perspective estimate, not camera intrinsics. The edge fits estimate the visible key area, not the ends of the instrument. Hands and other striped objects can break these estimates. Keep manual calibration available.

This works on the supplied frame without the download and startup cost of OpenCV.js. Use jpeg-js only in Node tests.
