export const TEST_STRING_KEY = "TzKsqxvleRew5TUe1WTZGFryxBIZUTp1";

export const TEST_ENCRYPTED_DATA = {
  "data": "JZeaDN+COFXO+llg/mpPugEyLRCuDmKiXoeHl6tRWZs=",
  "iv": "UZ5cZgb3yey6PB6xvl+OzA=="
};

export const TEST_CLEAR_DATA = {
  value: "test",
};

/**
 * Messages in the old (v1) format, written by the library at commit 9875a48,
 * before v2 existed. They cannot be made again: do not edit them. `clear`, `iv`
 * and `data` are base64.
 */
export const V1_MESSAGES = [
  {
    "name": "key shorter than 32",
    "key": "abc",
    "clear": "c2hvcnQga2V5",
    "iv": "8bN53Z5Y8PM3e1nfQ8Xhkg==",
    "data": "cXa3z8dPPPKMLFDfF1QtJU8Q4/gXHVxtSQ=="
  },
  {
    "name": "key repeated to 32",
    "key": "abcabc",
    "clear": "cmVwZWF0ZWQga2V5",
    "iv": "FQkz5lJCccDmEkVCZb7IiQ==",
    "data": "npFCWJkS8sAghS8wYL/nrgm5BejaU3VhFwuuRw=="
  },
  {
    "name": "key of 31",
    "key": "TzKsqxvleRew5TUe1WTZGFryxBIZUTp",
    "clear": "MzE=",
    "iv": "0ErwtVq2Xl8NmCL0/HrfTg==",
    "data": "8DqM4Tsf2OlV42ho6RWu7oXl"
  },
  {
    "name": "key of 32",
    "key": "TzKsqxvleRew5TUe1WTZGFryxBIZUTp1",
    "clear": "ZXhhY3Qga2V5",
    "iv": "xjHAfh/hir8Psh5j6joqLA==",
    "data": "PtSTk7BmHGRoxymr9+KXA8xrgKrjYL9tBw=="
  },
  {
    "name": "key longer than 32",
    "key": "TzKsqxvleRew5TUe1WTZGFryxBIZUTp1-tail",
    "clear": "bG9uZyBrZXk=",
    "iv": "540PbwJXfG9dBR/0ds2K1Q==",
    "data": "SsWg3P5QdtcDA5p+OK5Hwnn3/+C5VdZN"
  },
  {
    "name": "non-ASCII after character 32 of the key",
    "key": "TzKsqxvleRew5TUe1WTZGFryxBIZUTp1é",
    "clear": "aWdub3JlZCB0YWls",
    "iv": "gzE69clRh2hmhc19+7xoqw==",
    "data": "qEzZVTbM95WceiyAlIyhswj6S7XwpKMdekDiwQ=="
  },
  {
    "name": "non-ASCII text",
    "key": "abc",
    "clear": "bmHDr3ZlINC/0LDRgNC+0LvRjCDwn5SR",
    "iv": "xHbC1bbroX35OmmAYavpfg==",
    "data": "M/Ujz87bd60J9CsprIqBatjx9NdeCfD+/+Kj1vf5+TdeGmpEaad70g=="
  },
  {
    "name": "empty text",
    "key": "abc",
    "clear": "",
    "iv": "htITlcswVsJYZLL/megTKw==",
    "data": "tedsxkC0QGkYDgB1+uBItw=="
  },
  {
    "name": "text with a byte order mark",
    "key": "abc",
    "clear": "77u/dGV4dA==",
    "iv": "1u8AUVLoqN+l7rr10TGMSQ==",
    "data": "Px3SJryVCd+y2ix8CnRFeFqmuwqOlHk="
  },
  {
    "name": "Uint8Array",
    "key": "abc",
    "clear": "AAF/gP7/",
    "iv": "CY4T/W17b3/PkL9Ic2xoUw==",
    "data": "aJ7ZfVb6xhET0x1r0TVUavfMIRSZkA=="
  },
  {
    "name": "Uint8Array over part of a buffer",
    "key": "abc",
    "clear": "AAF/gP7/",
    "iv": "roCchm/hxCFE1hhtP4oOyA==",
    "data": "nqE+yjO7sXlg5sB+Ajz/21tdpiEIUQ=="
  },
  {
    "name": "ArrayBuffer",
    "key": "abc",
    "clear": "AAF/gP7/",
    "iv": "LMHxbyYuSC4/2tQQc4SoTw==",
    "data": "unEVYuV6fF6+lwWxJep0nqu4rBKZ4A=="
  },
  {
    "name": "DataView",
    "key": "abc",
    "clear": "AAF/gP7/",
    "iv": "jqwmGSi+YZmtHqW8f2YvTg==",
    "data": "D5nSfG6v1fXpFudvnLaMqGAOJjNkyA=="
  },
  {
    "name": "object, Secret.encrypt",
    "key": "abc",
    "clear": "eyJ2YWx1ZSI6IsOpIiwibGlzdCI6WzEsbnVsbCx7ImEiOnRydWV9XX0=",
    "iv": "TX1nYk6l+nH2cxB2ZG2WmQ==",
    "data": "bTlMH2Hbbe+Fu8VRxOpZxNswv+rbCIqvViAWqszndmCykAhGLwKOQtOwjHsCnenD5e4vWV0uqjGJ"
  },
  {
    "name": "object, encryptOnce, short key",
    "key": "abc",
    "clear": "eyJ2YWx1ZSI6IsOpIiwibGlzdCI6WzEsbnVsbCx7ImEiOnRydWV9XX0=",
    "iv": "FRkmDNo0FC0wgvRWSB0BeA==",
    "data": "pqw7toUqJQEFFjSqWLOadtzpEXX2fKkWkNmNzyd4N9LbgDb3Er3V/J5Gqak/DfR4tW8gcwg3eaO3"
  },
  {
    "name": "object, encryptOnce, exact key",
    "key": "TzKsqxvleRew5TUe1WTZGFryxBIZUTp1",
    "clear": "eyJ2YWx1ZSI6IsOpIiwibGlzdCI6WzEsbnVsbCx7ImEiOnRydWV9XX0=",
    "iv": "cTgj5OfgGk4BMjYybgg+Fw==",
    "data": "ysiyyFEMPDea4snQYCeK9BntZ+68CU6zpAYASGrljnBY6FDW6425jNdEYnnVtNeIbAs9x3CvEI0l"
  },
  {
    "name": "object, encryptOnce, long key",
    "key": "TzKsqxvleRew5TUe1WTZGFryxBIZUTp1-tail",
    "clear": "eyJ2YWx1ZSI6IsOpIiwibGlzdCI6WzEsbnVsbCx7ImEiOnRydWV9XX0=",
    "iv": "ZnMAdMAPnqilDpzIk+u/lQ==",
    "data": "oynckDDIV6a3HaXzJdtw0pwWdv6b2p0CMQW31OpIUhtErBgwuOuFad1xw5mMIyZup788XnHBi+uY"
  }
];

/**
 * A v2 message made with node:crypto, not with this library, to pin the layout.
 * It uses 1,000 iterations, a non-ASCII key and TEST_CLEAR_DATA.
 */
export const V2_MESSAGE = {
  key: "пароль",
  iv: "ZGVmZ2hpamtsbW5v",
  data: "VFNVRQIAAAPoAAECAwQFBgcICQoLDA0OD3NUKiFVLY27TOh76TtnkXHux/xQv4YuaXtOcwVKa/qC",
};
