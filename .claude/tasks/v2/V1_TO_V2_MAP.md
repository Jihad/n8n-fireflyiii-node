# Version 1 to version 2 action map

Generated from the built 1.1.0 node description on 2026-12-11. Every one of the 89 version 1 actions maps to a version 2 action; 71 distinct version 2 actions in 16 resources result.

This table is the source for the user-facing migration guide. "With" is the parameter value that selects the old behaviour inside the new action.

| Version 1 resource | Version 1 operation | Version 2 action | With |
|---|---|---|---|
| General | Search All API | Transaction: Search / Account: Search | Search For: Transactions or Accounts becomes two actions |
| General | Insights | Report: Get Insight |  |
| General | Export Data | Report: Export Data |  |
| About API | Get General System Info | System: Get Info |  |
| About API | Get Current Authenticated User Info | System: Get Current User |  |
| About API | Cron Jobs Endpoint | System: Run Cron Jobs |  |
| Accounts API | Get Transactions | Transaction: Get Many | Filter By: Account |
| Accounts API | Get Attachments | Attachment: Get Many | Attached To: Account |
| Accounts API | Get Piggy Banks | Piggy Bank: Get Many | Filter By: Account |
| Accounts API | List Accounts | Account: Get Many |  |
| Accounts API | Create Account | Account: Create |  |
| Accounts API | Get Account | Account: Get |  |
| Accounts API | Update Account | Account: Update |  |
| Accounts API | Delete Account | Account: Delete |  |
| Available Budgets API | Get Available Budget | Available Budget: Get |  |
| Available Budgets API | List Available Budgets | Available Budget: Get Many |  |
| Bills API | List Bills | Bill: Get Many |  |
| Bills API | Get Bill | Bill: Get |  |
| Bills API | Create Bill | Bill: Create |  |
| Bills API | Update Bill | Bill: Update |  |
| Bills API | Delete Bill | Bill: Delete |  |
| Bills API | Get Attachments | Attachment: Get Many | Attached To: Bill |
| Bills API | Get Rules | Rule: Get Many | Filter By: Bill |
| Bills API | Get Transactions | Transaction: Get Many | Filter By: Bill |
| Budgets API | List Budgets | Budget: Get Many |  |
| Budgets API | Get Budget | Budget: Get |  |
| Budgets API | Create Budget | Budget: Create |  |
| Budgets API | Update Budget | Budget: Update |  |
| Budgets API | Delete Budget | Budget: Delete |  |
| Budgets API | List Budget Limits | Budget Limit: Get Many | Filter By: Budget |
| Budgets API | Create Budget Limit | Budget Limit: Create |  |
| Budgets API | Get Budget Limit | Budget Limit: Get |  |
| Budgets API | Update Budget Limit | Budget Limit: Update |  |
| Budgets API | Delete Budget Limit | Budget Limit: Delete |  |
| Budgets API | Get Transactions | Transaction: Get Many | Filter By: Budget |
| Budgets API | Get Attachments | Attachment: Get Many | Attached To: Budget |
| Budgets API | Get Limit Transactions | Transaction: Get Many | Filter By: Budget Limit |
| Budgets API | List All Budget Limits | Budget Limit: Get Many |  |
| Budgets API | Get Transactions Without Budget | Transaction: Get Many | Filter By: Without Budget |
| Transactions API | List Transactions | Transaction: Get Many |  |
| Transactions API | Get Transaction | Transaction: Get |  |
| Transactions API | Create Transaction | Transaction: Create |  |
| Transactions API | Update Transaction | Transaction: Update |  |
| Transactions API | Delete Transaction | Transaction: Delete |  |
| Transactions API | Get Attachments | Attachment: Get Many | Attached To: Transaction |
| Transactions API | Get Piggy Bank Events | Piggy Bank: Get Events | Events Of: Transaction |
| Transactions API | List Transaction Links for a Journal | Transaction: Get Links |  |
| Transactions API | Get Transaction Journal | Transaction: Get | Look Up By: Split ID |
| Transactions API | Delete Split From Transaction | Transaction: Delete Split |  |
| Categories API | List Categories | Category: Get Many |  |
| Categories API | Get Category | Category: Get |  |
| Categories API | Create Category | Category: Create |  |
| Categories API | Update Category | Category: Update |  |
| Categories API | Delete Category | Category: Delete |  |
| Categories API | Get Transactions by Category | Transaction: Get Many | Filter By: Category |
| Tags API | List Tags | Tag: Get Many |  |
| Tags API | Get Tag | Tag: Get |  |
| Tags API | Create Tag | Tag: Create |  |
| Tags API | Update Tag | Tag: Update |  |
| Tags API | Delete Tag | Tag: Delete |  |
| Tags API | Get Transactions by Tag | Transaction: Get Many | Filter By: Tag |
| Rules & Groups API | List Rule Groups | Rule Group: Get Many |  |
| Rules & Groups API | Get Rule Group | Rule Group: Get |  |
| Rules & Groups API | List Rules in Group | Rule: Get Many | Filter By: Rule Group |
| Rules & Groups API | Test Rule Group | Rule Group: Test |  |
| Rules & Groups API | Trigger Rule Group | Rule Group: Trigger |  |
| Rules & Groups API | List Rules | Rule: Get Many |  |
| Rules & Groups API | Get Rule | Rule: Get |  |
| Rules & Groups API | Test Rule | Rule: Test |  |
| Rules & Groups API | Trigger Rule | Rule: Trigger |  |
| Piggy Banks API | List Piggy Banks | Piggy Bank: Get Many |  |
| Piggy Banks API | Get Piggy Bank | Piggy Bank: Get |  |
| Piggy Banks API | Create Piggy Bank | Piggy Bank: Create |  |
| Piggy Banks API | Update Piggy Bank | Piggy Bank: Update |  |
| Piggy Banks API | Delete Piggy Bank | Piggy Bank: Delete |  |
| Piggy Banks API | Get Events | Piggy Bank: Get Events | Events Of: Piggy Bank |
| Piggy Banks API | Get Attachments | Attachment: Get Many | Attached To: Piggy Bank |
| Object Groups API | Delete Object Group | Object Group: Delete |  |
| Object Groups API | Get Bills | Bill: Get Many | Filter By: Object Group |
| Object Groups API | Get Object Group | Object Group: Get |  |
| Object Groups API | Get Piggy Banks | Piggy Bank: Get Many | Filter By: Object Group |
| Object Groups API | List Object Groups | Object Group: Get Many |  |
| Object Groups API | Update Object Group | Object Group: Update |  |
| Recurrences API | List Recurrences | Recurrence: Get Many |  |
| Recurrences API | Get Recurrence | Recurrence: Get |  |
| Recurrences API | Create Recurrence | Recurrence: Create |  |
| Recurrences API | Update Recurrence | Recurrence: Update |  |
| Recurrences API | Delete Recurrence | Recurrence: Delete |  |
| Recurrences API | Trigger Recurrence | Recurrence: Trigger |  |

## Version 2 actions per resource

| Resource | Count | Actions |
|---|---|---|
| Account | 6 | Create, Delete, Get, Get Many, Search, Update |
| Attachment | 1 | Get Many |
| Available Budget | 2 | Get, Get Many |
| Bill | 5 | Create, Delete, Get, Get Many, Update |
| Budget | 5 | Create, Delete, Get, Get Many, Update |
| Budget Limit | 5 | Create, Delete, Get, Get Many, Update |
| Category | 5 | Create, Delete, Get, Get Many, Update |
| Object Group | 4 | Delete, Get, Get Many, Update |
| Piggy Bank | 6 | Create, Delete, Get, Get Events, Get Many, Update |
| Recurrence | 6 | Create, Delete, Get, Get Many, Trigger, Update |
| Report | 2 | Export Data, Get Insight |
| Rule | 4 | Get, Get Many, Test, Trigger |
| Rule Group | 4 | Get, Get Many, Test, Trigger |
| System | 3 | Get Current User, Get Info, Run Cron Jobs |
| Tag | 5 | Create, Delete, Get, Get Many, Update |
| Transaction | 8 | Create, Delete, Delete Split, Get, Get Links, Get Many, Search, Update |
