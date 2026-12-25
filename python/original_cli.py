"""
Original four-member academic CLI Banking Management System
University of Engineering and Technology

Preserved verbatim as the reference implementation (indentation restored
from the original source paste). This file is NOT executed automatically
by the web server. Web requests execute python/banking_engine.py, which
preserves the exact same constants, validations, and financial rules.
"""

ACCOUNTS_FILE = "accounts.txt"
TRANSACTIONS_FILE = "transactions.txt"
ADMIN_PASSWORD = "admin123"
MIN_BALANCE = {"Savings": 500.0, "Current": 0.0}
INTEREST_RATE = 0.01
MAX_AMOUNT = 1000000.0

accounts = []
transactions = []


def load_data():
    """Read accounts and transactions from the text files into the lists."""
    accounts.clear()
    transactions.clear()
    try:
        file = open(ACCOUNTS_FILE, "r")
        for line in file:
            line = line.strip()
            if line == "":
                continue
            parts = line.split("|")
            try:
                if len(parts) != 6:
                    raise ValueError
                account = {
                    "acc_no": parts[0],
                    "name": parts[1],
                    "phone": parts[2],
                    "type": parts[3],
                    "pin": parts[4],
                    "balance": float(parts[5]),
                }
                accounts.append(account)
            except ValueError:
                print("Warning: a damaged account record was skipped.")
        file.close()
    except FileNotFoundError:
        pass

    try:
        file = open(TRANSACTIONS_FILE, "r")
        for line in file:
            line = line.strip()
            if line == "":
                continue
            parts = line.split("|")
            try:
                if len(parts) != 6:
                    raise ValueError
                txn = {
                    "acc_no": parts[0],
                    "txn_id": parts[1],
                    "type": parts[2],
                    "amount": float(parts[3]),
                    "balance_after": float(parts[4]),
                    "note": parts[5],
                }
                transactions.append(txn)
            except ValueError:
                print("Warning: a damaged transaction record was skipped.")
        file.close()
    except FileNotFoundError:
        pass


def save_data():
    """Write both lists back to the text files."""
    try:
        file = open(ACCOUNTS_FILE, "w")
        for acc in accounts:
            line = (
                acc["acc_no"]
                + "|"
                + acc["name"]
                + "|"
                + acc["phone"]
                + "|"
                + acc["type"]
                + "|"
                + acc["pin"]
                + "|"
                + str(acc["balance"])
            )
            file.write(line + "\n")
        file.close()

        file = open(TRANSACTIONS_FILE, "w")
        for txn in transactions:
            line = (
                txn["acc_no"]
                + "|"
                + txn["txn_id"]
                + "|"
                + txn["type"]
                + "|"
                + str(txn["amount"])
                + "|"
                + str(txn["balance_after"])
                + "|"
                + txn["note"]
            )
            file.write(line + "\n")
        file.close()
    except OSError:
        print("Error: could not save data. Check the folder permissions.")


def money(value):
    """Format a number as money, e.g. Rs. 1,500.00"""
    return "Rs. {:,.2f}".format(value)


def pause():
    input("\nPress Enter to continue...")


def confirm(question):
    """Ask a yes/no question. Returns True for yes."""
    while True:
        answer = input(question + " (y/n): ").strip().lower()
        if answer == "y":
            return True
        elif answer == "n":
            return False
        print("Please type y or n.")


def get_name(prompt):
    """Name must contain only letters and spaces."""
    while True:
        name = input(prompt).strip()
        if name == "":
            print("Name cannot be empty.")
            continue
        valid = True
        for ch in name:
            if not (ch.isalpha() or ch == " "):
                valid = False
        if valid:
            return name.title()
        print("Name can contain only letters and spaces.")


def get_phone(prompt):
    """Phone must be 11 digits and start with 03 (e.g. 03001234567)."""
    while True:
        phone = input(prompt).strip()
        if phone.isdigit() and len(phone) == 11 and phone.startswith("03"):
            return phone
        print("Invalid phone. Use 11 digits starting with 03 (e.g. 03001234567).")


def get_pin(prompt):
    """PIN must be exactly 4 digits."""
    while True:
        pin = input(prompt).strip()
        if pin.isdigit() and len(pin) == 4:
            return pin
        print("PIN must be exactly 4 digits.")


def get_amount(prompt):
    """Ask for an amount. Returns a float, or None if the user cancels."""
    while True:
        text = input(prompt + " (or 'c' to cancel): ").strip()
        if text.lower() == "c":
            return None
        try:
            amount = float(text)
        except ValueError:
            print("Invalid amount. Enter numbers only, e.g. 1500 or 1500.50")
            continue
        if not amount > 0:
            print("Amount must be greater than zero.")
        elif amount > MAX_AMOUNT:
            print("Amount is too large. Maximum per transaction is " + money(MAX_AMOUNT))
        else:
            return round(amount, 2)


def choose_account_type():
    while True:
        print("\nAccount types:")
        print(" 1. Savings (minimum balance " + money(MIN_BALANCE["Savings"]) + ")")
        print(" 2. Current (no minimum balance)")
        choice = input("Choose type (1 or 2): ").strip()
        if choice == "1":
            return "Savings"
        elif choice == "2":
            return "Current"
        print("Invalid choice. Please enter 1 or 2.")


def find_account(acc_no):
    """Search the accounts list. Returns the account dictionary or None."""
    for acc in accounts:
        if acc["acc_no"] == acc_no:
            return acc
    return None


def generate_account_number():
    """Next number = highest number ever used + 1 (starts at 1001)."""
    highest = 1000
    for acc in accounts:
        if int(acc["acc_no"]) > highest:
            highest = int(acc["acc_no"])
    for txn in transactions:
        if int(txn["acc_no"]) > highest:
            highest = int(txn["acc_no"])
    return str(highest + 1)


def record_transaction(acc_no, kind, amount, balance_after, note):
    """Add one transaction to the history with a unique ID."""
    txn_id = "T" + str(len(transactions) + 1).zfill(4)
    txn = {
        "acc_no": acc_no,
        "txn_id": txn_id,
        "type": kind,
        "amount": amount,
        "balance_after": balance_after,
        "note": note,
    }
    transactions.append(txn)


def register_account():
    print("\n" + "=" * 50)
    print(" OPEN A NEW ACCOUNT")
    print("=" * 50)
    name = get_name("Full name: ")
    phone = get_phone("Phone number (03XXXXXXXXX): ")
    acc_type = choose_account_type()
    while True:
        pin = get_pin("Set a 4-digit PIN: ")
        pin2 = get_pin("Confirm PIN: ")
        if pin == pin2:
            break
        print("PINs do not match. Try again.")
    minimum = MIN_BALANCE[acc_type]
    while True:
        print("\nOpening deposit must be at least " + money(max(minimum, 1.0)) + ".")
        amount = get_amount("Opening deposit")
        if amount is None:
            print("Registration cancelled. No account was created.")
            return
        if amount >= minimum:
            break
        print("Deposit is below the minimum balance for a " + acc_type + " account.")
    acc_no = generate_account_number()
    account = {
        "acc_no": acc_no,
        "name": name,
        "phone": phone,
        "type": acc_type,
        "pin": pin,
        "balance": amount,
    }
    accounts.append(account)
    record_transaction(acc_no, "Opening", amount, amount, "Account opened")
    save_data()
    print("\nAccount created successfully!")
    print(" Account number : " + acc_no + " <-- keep this number safe")
    print(" Account holder : " + name)
    print(" Account type : " + acc_type)
    print(" Balance : " + money(amount))


def deposit(account):
    print("\n--- DEPOSIT ---")
    amount = get_amount("Amount to deposit")
    if amount is None:
        print("Deposit cancelled.")
        return
    account["balance"] = round(account["balance"] + amount, 2)
    record_transaction(account["acc_no"], "Deposit", amount, account["balance"], "Cash deposit")
    save_data()
    print("Deposit successful. New balance: " + money(account["balance"]))


def withdraw(account):
    print("\n--- WITHDRAW ---")
    minimum = MIN_BALANCE[account["type"]]
    available = round(account["balance"] - minimum, 2)
    print("Available to withdraw: " + money(available))
    amount = get_amount("Amount to withdraw")
    if amount is None:
        print("Withdrawal cancelled.")
        return
    if amount > available:
        print("Transaction rejected: insufficient balance.")
        if minimum > 0:
            print("(A " + account["type"] + " account must keep at least " + money(minimum) + ")")
        return
    account["balance"] = round(account["balance"] - amount, 2)
    record_transaction(account["acc_no"], "Withdrawal", amount, account["balance"], "Cash withdrawal")
    save_data()
    print("Withdrawal successful. New balance: " + money(account["balance"]))


def transfer(account):
    print("\n--- TRANSFER MONEY ---")
    target_no = input("Receiver's account number: ").strip()
    if target_no == account["acc_no"]:
        print("You cannot transfer money to your own account.")
        return
    target = find_account(target_no)
    if target is None:
        print("Receiver account not found.")
        return
    minimum = MIN_BALANCE[account["type"]]
    available = round(account["balance"] - minimum, 2)
    print("Receiver: " + target["name"] + " | You can send up to " + money(available))
    amount = get_amount("Amount to transfer")
    if amount is None:
        print("Transfer cancelled.")
        return
    if amount > available:
        print("Transaction rejected: insufficient balance.")
        return
    if not confirm("Send " + money(amount) + " to " + target["name"] + "?"):
        print("Transfer cancelled.")
        return
    account["balance"] = round(account["balance"] - amount, 2)
    target["balance"] = round(target["balance"] + amount, 2)
    record_transaction(account["acc_no"], "Transfer Out", amount, account["balance"], "To " + target["acc_no"])
    record_transaction(target["acc_no"], "Transfer In", amount, target["balance"], "From " + account["acc_no"])
    save_data()
    print("Transfer successful. Your new balance: " + money(account["balance"]))


def check_balance(account):
    print("\n--- BALANCE INQUIRY ---")
    print("Account " + account["acc_no"] + " (" + account["name"] + ")")
    print("Current balance: " + money(account["balance"]))


def show_account_details(account):
    print("\n" + "-" * 40)
    print(" Account number : " + account["acc_no"])
    print(" Name : " + account["name"])
    print(" Phone : " + account["phone"])
    print(" Account type : " + account["type"])
    print(" Balance : " + money(account["balance"]))
    print("-" * 40)


def view_history(account, limit=0):
    """Show transactions of one account. limit=5 shows only the last 5."""
    history = []
    for txn in transactions:
        if txn["acc_no"] == account["acc_no"]:
            history.append(txn)
    if limit > 0:
        history = history[-limit:]
    print("\n--- TRANSACTION HISTORY: " + account["acc_no"] + " (" + account["name"] + ") ---")
    if len(history) == 0:
        print("No transactions found.")
        return
    print("{:<7} {:<13} {:>14} {:>14} {}".format("ID", "Type", "Amount", "Balance", "Note"))
    print("-" * 65)
    for txn in history:
        print(
            "{:<7} {:<13} {:>14} {:>14} {}".format(
                txn["txn_id"],
                txn["type"],
                money(txn["amount"]),
                money(txn["balance_after"]),
                txn["note"],
            )
        )


def search_accounts():
    """Search by account number or part of a name."""
    print("\n--- SEARCH ACCOUNTS ---")
    word = input("Enter account number or name: ").strip().lower()
    if word == "":
        print("Nothing entered.")
        return
    found = []
    for acc in accounts:
        if word == acc["acc_no"] or word in acc["name"].lower():
            found.append(acc)
    if len(found) == 0:
        print("No account found matching '" + word + "'.")
        return
    print(str(len(found)) + " account(s) found:")
    for acc in found:
        show_account_details(acc)


def view_all_accounts():
    print("\n--- ALL ACCOUNTS ---")
    if len(accounts) == 0:
        print("No accounts registered yet.")
        return
    print("{:<8} {:<22} {:<9} {:>15}".format("Acc No", "Name", "Type", "Balance"))
    print("-" * 57)
    for acc in accounts:
        print(
            "{:<8} {:<22} {:<9} {:>15}".format(
                acc["acc_no"], acc["name"], acc["type"], money(acc["balance"])
            )
        )


def change_pin(account):
    print("\n--- CHANGE PIN ---")
    old = input("Enter current PIN: ").strip()
    if old != account["pin"]:
        print("Incorrect PIN.")
        return
    new = get_pin("Enter new 4-digit PIN: ")
    new2 = get_pin("Confirm new PIN: ")
    if new != new2:
        print("PINs do not match. PIN not changed.")
        return
    account["pin"] = new
    save_data()
    print("PIN changed successfully.")


def close_account(account):
    """Returns True if the account was closed."""
    print("\n--- CLOSE ACCOUNT ---")
    print("Remaining balance to be paid out: " + money(account["balance"]))
    pin = input("Enter PIN to confirm: ").strip()
    if pin != account["pin"]:
        print("Incorrect PIN. Account not closed.")
        return False
    if not confirm("Are you sure you want to permanently close this account?"):
        print("Account not closed.")
        return False
    record_transaction(account["acc_no"], "Closed", account["balance"], 0.0, "Account closed")
    accounts.remove(account)
    save_data()
    print("Account closed. Please collect " + money(account["balance"]) + " in cash.")
    return True


def customer_login():
    print("\n--- CUSTOMER LOGIN ---")
    acc_no = input("Account number: ").strip()
    account = find_account(acc_no)
    if account is None:
        print("Account not found.")
        return None
    attempts = 3
    while attempts > 0:
        pin = input("Enter PIN: ").strip()
        if pin == account["pin"]:
            print("\nWelcome, " + account["name"] + "!")
            return account
        attempts = attempts - 1
        if attempts > 0:
            print("Wrong PIN. Attempts left: " + str(attempts))
    print("Too many wrong attempts. Returning to main menu.")
    return None


def customer_menu(account):
    while True:
        print("\n" + "=" * 50)
        print(" CUSTOMER MENU - " + account["name"] + " (" + account["acc_no"] + ")")
        print("=" * 50)
        print(" 1. Check balance")
        print(" 2. Deposit")
        print(" 3. Withdraw")
        print(" 4. Transfer money")
        print(" 5. Mini statement (last 5)")
        print(" 6. Full transaction history")
        print(" 7. Account details")
        print(" 8. Change PIN")
        print(" 9. Close account")
        print(" 0. Logout")
        choice = input("Enter your choice: ").strip()
        if choice == "1":
            check_balance(account)
        elif choice == "2":
            deposit(account)
        elif choice == "3":
            withdraw(account)
        elif choice == "4":
            transfer(account)
        elif choice == "5":
            view_history(account, 5)
        elif choice == "6":
            view_history(account)
        elif choice == "7":
            show_account_details(account)
        elif choice == "8":
            change_pin(account)
        elif choice == "9":
            if close_account(account):
                pause()
                return
        elif choice == "0":
            print("Logged out successfully.")
            return
        else:
            print("Invalid choice. Please select a number from the menu.")
        pause()


def apply_interest():
    """Add interest to every Savings account (admin only)."""
    print("\n--- APPLY MONTHLY INTEREST (" + str(INTEREST_RATE * 100) + "%) ---")
    count = 0
    for acc in accounts:
        if acc["type"] == "Savings":
            interest = round(acc["balance"] * INTEREST_RATE, 2)
            acc["balance"] = round(acc["balance"] + interest, 2)
            record_transaction(acc["acc_no"], "Interest", interest, acc["balance"], "Monthly interest")
            count = count + 1
    save_data()
    print("Interest added to " + str(count) + " Savings account(s).")


def bank_summary():
    print("\n--- BANK SUMMARY ---")
    total = 0.0
    savings_count = 0
    current_count = 0
    for acc in accounts:
        total = total + acc["balance"]
        if acc["type"] == "Savings":
            savings_count = savings_count + 1
        else:
            current_count = current_count + 1
    print("Total accounts : " + str(len(accounts)))
    print(" Savings : " + str(savings_count))
    print(" Current : " + str(current_count))
    print("Total deposits : " + money(total))
    print("Total transactions recorded: " + str(len(transactions)))


def admin_menu():
    print("\n--- ADMIN LOGIN ---")
    password = input("Enter admin password: ").strip()
    if password != ADMIN_PASSWORD:
        print("Incorrect password.")
        return
    while True:
        print("\n" + "=" * 50)
        print(" ADMIN MENU")
        print("=" * 50)
        print(" 1. View all accounts")
        print(" 2. Search account")
        print(" 3. View an account's transaction history")
        print(" 4. Bank summary")
        print(" 5. Apply monthly interest to Savings accounts")
        print(" 0. Back to main menu")
        choice = input("Enter your choice: ").strip()
        if choice == "1":
            view_all_accounts()
        elif choice == "2":
            search_accounts()
        elif choice == "3":
            acc_no = input("Enter account number: ").strip()
            account = find_account(acc_no)
            if account is None:
                print("Account not found.")
            else:
                view_history(account)
        elif choice == "4":
            bank_summary()
        elif choice == "5":
            apply_interest()
        elif choice == "0":
            return
        else:
            print("Invalid choice. Please select a number from the menu.")
        pause()


def main():
    load_data()
    print("=" * 50)
    print(" BANKING MANAGEMENT SYSTEM")
    print(" University of Engineering and Technology")
    print("=" * 50)
    while True:
        print("\n" + "=" * 50)
        print(" MAIN MENU")
        print("=" * 50)
        print(" 1. Open a new account")
        print(" 2. Customer login")
        print(" 3. Admin login")
        print(" 4. Exit")
        choice = input("Enter your choice: ").strip()
        if choice == "1":
            register_account()
            pause()
        elif choice == "2":
            account = customer_login()
            if account is not None:
                customer_menu(account)
            else:
                pause()
        elif choice == "3":
            admin_menu()
        elif choice == "4":
            save_data()
            print("\nThank you for using the Banking Management System. Goodbye!")
            break
        else:
            print("Invalid choice. Please enter 1, 2, 3 or 4.")


if __name__ == "__main__":
    main()
