# Booking Form: authoring guide

The booking request forms of the live site:

- **Booking Form**: the lounge booking request (`/en-uk/makeabooking`, "Lounge Booking Request"),
  sent to the `bookingRequest` endpoint.
- **Booking Form (group-form)**: the group booking request (`/en-uk/group-booking`), sent to the
  `groupBooking` endpoint.

Authors write the texts and the lists; the block's code sets the field types, the keys sent, the
rules, the two-column layout and where the form is sent (the lounge booking request goes to the
booking API's `formSubmit`, the group booking to its `groupBooking`). It works as the Contact Form:
the same rows, checks and captcha. Once sent, both show the "Submission Successful!" dialog with
the authored success message over the emptied form.

On the page: a **Title (center, intro-wide)** with the heading and the intro text, a **Divider**,
then this block.

## Table: 5 columns

| Booking Form |  |  |  |  |
| --- | --- | --- | --- | --- |
| *Field* | *Label* | *Placeholder* | *Required* | *Error* |

- **Field**: the field's name (below). **Label**: the visible label (checkbox labels keep links).
- **Placeholder**: the hint in an empty field. For the dropdowns: the empty choice on the first
  line (`Select`), then one option per line; `Hong Kong SAR = HKG` shows the first and sends the
  second (`locationOfService`: only the empty choice, `Select`; its countries come from the
  countries service). For `servicesRequired`: one service per line (`Lounge Use = LoungeUse`). For
  `lengthOfStay`: the unit after the number (`hours`).
- **Required**: `yes`, or empty; ✱ fields are always required.
- **Error**: line 1, the message when empty; line 2 (optional), the message when the format is wrong.
- **people** row (group-form): its Error cell is the message when adults and children together are
  fewer than 10.
- **captcha**, **submit**, **success**, **error** rows: as the Contact Form (the captcha message,
  the button text, the message after sending, the message when sending fails).

## Booking Form: the lounge booking request

41px fields, the columns 64px apart, as the Contact Us form; the captcha and the button in the
second column, side by side when it has room (as the source).

| Field | What it is |
| --- | --- |
| `locationOfService` ✱ | The countries of the countries service that have areas in the `data/area-of-service` sheet, in the page's language (below); sent as the country code (`HK`) |
| `areaOfService` ✱ | The areas of the chosen country, from the `data/area-of-service` sheet, in the page's language (below). A choice is asked for once the list has areas; its Error cell is the message. Sent as `locationOfServiceCity` |
| `emailAddress` ✱ | Email address, at most 200 |
| `contactNumber` ✱ | Numbers only (the number keypad on phones; anything else typed or pasted is left out), at most 12 |
| `smartTravellerMembershipNumber` | Text, at most 200 |
| `title` ✱ | Title dropdown |
| `firstName` ✱, `lastName` ✱ | Names, at most 200 |
| `servicesRequired` ✱ | Checkboxes, at least one; sent as the checked values, each followed by `;` (`LoungeUse;Shower;`) |
| `numberOfPrivateRestingAreas` ✱ | Dropdown (`N/A`, 1 to 10) |
| `travelType` ✱ | Dropdown (Arrival, Departure, Transit) |
| `noOfAdults` ✱ (**starts the second column**), `noOfChildren` | Dropdowns, side by side |
| `serviceStartDate` ✱, `serviceStartTime` | Date on the site's calendar (as the Booking Widget's), starting today, days before today not pickable, sent as `2026-11-20`; − and + by half an hour from 10:00 AM, sent as `10:00` |
| `serviceEndDate` ✱, `serviceEndTime` | Date on the same calendar, not before the start date: its first day follows the start, and an end before a new start moves up to it (its Error line 2 is the message); − and + by half an hour from 11:00 AM |
| `remarks` | A 12-line text box, sent as `remark` |
| `consent` ✱ | Privacy checkbox |

## Booking Form (group-form): the group booking request

45px fields, the columns 24px apart; the captcha (left) and the button (right) under the columns.

| Field | What it is |
| --- | --- |
| `emailAddress` ✱, `title` ✱, `firstName` ✱, `lastName` ✱, `contactNumber` ✱ | As above |
| `locationOfService` ✱ | Every country of the countries service, in the page's language; sent as the country code |
| `areaOfService` ✱ | As above |
| `servicesRequired` ✱ | As above |
| `noOfAdults` ✱ (**starts the second column**), `noOfChildren` | Dropdowns, side by side; together at least 10 (the `people` message) |
| `serviceStartDate` ✱ | Date on the site's calendar, starting today, days before today not pickable; sent as `2026-11-20` |
| `serviceStartTime` | − and + by half an hour from 6:00 PM, round the clock; sent as `18:00` |
| `lengthOfStay` | − and + by half an hour from 3.5, between 2 and 18; sent as a number |
| `remarks` | An 18-line text box |
| `subscribeNewsletter` | Newsletter checkbox |
| `consent` ✱ | Privacy checkbox |

## The APIs

- **groupBooking** (POST, JSON, `/api/v1/web/ppg-app/groupBooking`): the group form's own body,
  the dropdowns' and the services' choices as shown:

  ```json
  {
    "Title": "Mr", "FirstName": "Alex", "LastName": "Guest", "EmailAddress": "guest@example.com",
    "ContactNumber": "85212345678", "LocationOfService": "Hong Kong SAR, China",
    "LocationOfServiceCity": "Hong Kong (HKG)", "ServiceRequired": "Lounge Use, Private Resting Area",
    "NoOfAdults": 10, "NoOfChildren": 0, "ServiceStartDate": "2026-12-10", "ServiceStartTime": "18:00",
    "LengthOfStay": "3.5 hours", "Remarks": "", "SubscribeNewsletter": true,
    "captchaToken": "<hCaptcha token>"
  }
  ```

  - `Title` without its dot ("Mr." is `Mr`); `LocationOfService` the country's name, and
    `LocationOfServiceCity` the area's name ('' for a country without areas); `ServiceRequired`
    the ticked services' labels, comma-separated; `LengthOfStay` with its unit.
  - The consent isn't sent (it's required on the page).
- **bookingRequest**: the booking API's `formSubmit` (`/api/v1/web/ppg-app/formSubmit`, POST,
  JSON): the Booking Form's fields above by key (e.g. `locationOfService`, `locationOfServiceCity`,
  `servicesRequired` `LoungeUse;`, `noOfAdults` `1`, `serviceStartDate` `2026-12-10`,
  `serviceStartTime` `10:00`, `remark`, `consent`), and `h-captcha-response`: a fresh token from
  the site key in the config sheet (`hcaptcha-site-key`), which has to be the one paired with the
  API's hCaptcha secret (hCaptcha's test key's token is refused). Without a token it answers 400
  `CAPTCHA_REQUIRED`.

## The countries and the areas of service

**The countries** come from the countries service (`GetCountries`, `scripts/endpoints.js`), as for the
other forms' country fields (`getCountries` in `scripts/forms.js`): its `countryCode` is what's sent as
`locationOfService`, its `countryName` is shown, sorted by name. The service is asked in the page's
language (`languageCode`: `en-uk`, `zh-cn`, `zh-hk`, `ja-jp`, `pt-br`); it answers in English for now.
New or renamed countries come from the service, not from Document Authoring. The list is kept in the
browser's session storage (`ppl-countries:<language>`) for a day at most, so the service is asked once
per tab and language; a new or closed tab asks again.

**The areas of service** come from a sheet in Document Authoring, for both forms and every language,
joined to the countries by the country's ISO code. Each language column holds the name shown on that
language's pages; an empty cell shows the `en-uk` name. The rows' order is the dropdown's order.

**`data/area-of-service`** (`/data/area-of-service.json`): one row per area.

| countryCode | Value | en-uk | zh-cn | zh-hk | ja-jp | pt-br |
| --- | --- | --- | --- | --- | --- | --- |
| HK | HongKong(HKG) | Hong Kong (HKG) | 香港 (HKG) | 香港 (HKG) | 香港 (HKG) | Hong Kong (HKG) |

- **Value** is what the lounge booking request sends as `locationOfServiceCity`, the same in every
  language; the group booking sends the area's name in the page's language.
- The lounge booking request lists only the countries that have areas; the group booking lists every
  country of the service. A country without areas leaves Area of Service empty and optional.
- A new area is a new row; it shows once the sheet is previewed (and on the live site once it's
  published). If the countries (or, for the lounge booking request, the area sheet) can't be read,
  the dropdown keeps any list authored in its row.
- The `data/country` sheet is no longer read.

## The dates

The calendar is the site's own (`scripts/date-picker.js`, the Booking Widget's and the lounge
page's), styled in this block's CSS: the date in the form's pill as the site writes it
("06 Nov 2026", "2026年11月6日"), a calendar of one month that pops up under it (Date and close,
previous and next, the days; the arrow keys, Page Up and Page Down, Enter and Escape work).
A form reset goes back to today.
