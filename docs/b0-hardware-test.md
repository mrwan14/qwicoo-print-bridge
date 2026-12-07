# B0: hardware test on a real Windows PC (about 45 minutes)

Needs: a Windows 10/11 PC, a thermal printer (ideally a network Xprinter such as XP-80C with LAN, and
if possible a second one, USB or network, for receipts), the installer `Qwicoo-Print-Setup.exe`
(0.2.0 or later), and a Qwicoo branch with Kitchen printing turned on and "Print guest receipt after
payment" on (staging or a test branch, not a live restaurant). For section H, a second PC.

Write down the result of each step (✅ / ❌ + a photo of the ticket when something looks wrong).

## A. Install and pair
1. Run the installer. Windows shows "Windows protected your PC": "More info" → "Run anyway". The app opens.
2. In Qwicoo (branch admin): Branch settings → Service → Kitchen & printing → Paired printers →
   **Pair a device**. Type the code into the app, keep the name, press **Connect**.
   - Expected: the app moves to "Kitchen printer" (step 2 of 3) with "This PC prints kitchen tickets"
     switched on, and shows "Connected to <branch>".
   - In Qwicoo, the device appears in Paired printers as "Windows app".

## B. Network printer
3. Print the printer's self-test page (hold FEED while switching it on) and note its IP address.
4. In the app: Network printer → type the IP → **Check printer**. Expected: "Printer found: Ready".
5. **Test print**. Expected: a small ticket "TEST / Test ticket" comes out and the paper is cut.
   Check the Arabic text is joined and readable (switch the app to Arabic and test print again).
6. **Use this printer**. Expected: the app moves to "Receipt printer" (step 3 of 3) with "Same as
   kitchen printer" selected. Choose **None** for now and **Save**. Expected: status "Printing new
   orders", printer status "Ready"; the Receipt printer card says "No receipt printer on this PC".
7. Place a POS or QR order in the branch. Expected: a ticket prints within ~5 seconds; the order
   shows "Preparing" in Qwicoo.

## C. Printer problems (network printer)
8. Open the paper cover. Within ~40 s cashiers get "Kitchen printer cover is open"; the app shows
   "Cover open". Place an order: it must NOT print and stays "Submitted".
9. Close the cover. Expected: the waiting ticket prints within ~15 s; Qwicoo shows "printer is back".
10. Take the paper roll out (or let it run out). Expected: "Out of paper" alert; orders wait.
    Put paper back: waiting tickets print.
11. Unplug the printer's network cable for 1 minute. Expected: "offline" alert; tickets print when
    plugged back.
- If any of 8–11 shows "Can't report status" instead: note the printer model; printing still works,
  only the alerts are missing for that model.

## D. USB printer (if available)
12. Install the printer's Windows driver so it appears in Windows' printer list.
13. In the app: Change printer → USB printer → pick it → **Test print**. Expected: ticket prints.
14. **Use this printer**, place an order: ticket prints. Unplug the USB cable: status "Offline".

## E. Reliability
15. Close the app window: it keeps printing (icon in the tray). Place an order: it prints.
16. Restart the PC and don't touch anything. Place an order: it prints.
17. In Qwicoo, **Unpair** the device. Expected: within 30 s the app says "This PC was unpaired".

## G. Receipts (one printer and two printers)
18. Receipt printer card → **Add a receipt printer** → **Same as kitchen printer** → **Test print**.
    Expected: a "TEST PRINT" slip with the branch name and both Arabic and English lines. **Save**.
19. Take a cash POS payment (e.g. 250.00). Expected: within ~5 s the kitchen ticket and then the guest
    receipt come out of the same printer, no dialog in the browser. The receipt shows the same rows as
    the POS receipt: brand, branch, receipt number, date, items with prices, totals, "Cash · Paid",
    "Thank you". Amounts exactly as on screen (e.g. EGP 250.00).
20. In Orders, open the order → **Print receipt**. Expected: the same receipt marked **COPY**.
21. Open a new order without paying → **Print bill**. Expected: a bill with a big black **NOT PAID**
    at the top and bottom. Try it on a table with several orders: one bill with all the table's lines.
22. Settle part of a table bill (e.g. 200.00 of 600.00). Expected: one receipt with "This payment",
    "Paid so far" 200.00 and "Remaining" 400.00.
23. Record a 50.00 cash refund with a reason. Expected: a "REFUND" slip with the amount, method,
    receipt number and reason.
24. Switch the app to Arabic and the receipt language to **العربية** (Change → Receipt language), repeat
    19. Expected: Arabic receipt, right to left, joined letters, amounts readable (250.00 EGP), date in
    the right order. If the branch paper is 58 mm, check nothing is cut off at the edge.
25. With a second printer: Receipt printer → Change → **Another printer** → its IP (or USB) → **Check
    printer** ("Printer found: Ready") → **Test print** → **Save**. Take a payment: ticket on the kitchen
    printer, receipt on the receipt printer.
26. Open the receipt printer's cover. Expected: within ~40 s Qwicoo shows "Receipt printer problem"
    and the app's Receipt printer card shows "Cover open". Kitchen tickets keep printing on the kitchen
    printer. Take a payment: no receipt yet. Close the cover within 10 minutes: the receipt prints
    (marked LATE if it waited over a minute).
27. Unplug the PC's network for 2 minutes, take a payment, plug it back. Expected: the receipt prints
    once, marked LATE, and never twice.

## H. Receipt-only PC (second till)
28. On a second PC, install and pair (a new code). On "Kitchen printer", switch **This PC prints kitchen
    tickets** off → **Next** → Another printer → its printer → **Save**.
    Expected: status shows "This PC doesn't print kitchen tickets" and the Receipt printer card.
29. In Qwicoo, on the POS of that till pick "Receipt printer for this till" = this PC. Take a payment
    there. Expected: the receipt prints on the second PC's printer; the kitchen ticket still prints on
    the kitchen PC. The kitchen PC never says "Another device took over printing".
30. From the dashboard printer page, **Test print** the second PC. Expected: the test slip prints on its
    receipt printer.

## F. Send back
- The results list, photos of: the Arabic test ticket, a real order ticket, an Arabic and an English
  receipt, a NOT PAID bill, a table receipt, a refund slip, and any odd output.
- In the app: **Copy diagnostics** and paste it into the message.
