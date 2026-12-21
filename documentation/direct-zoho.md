# Direct Zoho Projects connection

In **Integrations**, choose **Connect Zoho**. Enter the URL of your trusted Zoho sign-in broker and continue. Open Zoho in your browser, enter the displayed code, and return to Open Work after authorizing access.

For development on the same machine, the existing broker starts with `npm run dev:broker` and defaults to `http://127.0.0.1:8787`. Its Redis instance and Zoho client setup are still required. A remote broker uses HTTPS. The broker handles sign-in and token refresh. Open Work reads projects and submits reviewed logs directly to Zoho Projects.

**Keep me signed in** uses the OS keyring. Linux uses the default Secret Service keyring when available. If the default wallet has not been created, Open Work uses its own wallet. Your desktop may prompt you to create or unlock it when you connect. Clear the checkbox to keep the sign-in in memory until Open Work closes. Credentials stay out of the workspace database, app backups, reports and renderer.

Choose a **Zoho project** by name in Integrations or **New task → From Zoho**. The picker shows active tickets by default and can show specific statuses. With access to several Zoho portals, select the portal first. A linked task keeps its Zoho project even after you browse another one.

To send time, open the project's **Prepare time export** form, select recorded work, and review the target, billing and notes. **Submit reviewed allocations** sends the saved entries to that project. Confirmed submissions show a Zoho log ID. If a response is lost, check Zoho before clearing an uncertain submission.

In **Add a task**, check **Sync to Zoho**, choose a project and task list, then click **Create & sync**. Open Work remembers the last confirmed destination. It saves your task locally before sending its name, description text and priority to Zoho. Images stay in Open Work. If Zoho cannot confirm the new ticket, review the saved task before retrying.

To send a local task to Zoho, right-click it and choose **Add to Zoho…**. Choose the project and task list, review the saved title and description, and select **Create in Zoho**. The ticket links to the original task. Your local schedule, timer, and recorded work stay with that task. If Zoho does not confirm creation, use **Review Zoho task…** to link the resulting ticket or verify that it is safe to retry.

The **Zoho Projects** button in the top bar opens after sign-in. In **From Open Work**, switch between **Unsynced** and **Synced** above the task list. Use **Add to Zoho** to create a ticket. Use **Log time to Zoho** to review recorded sessions and send them to the linked ticket or as standalone time for an unlinked task. Time-only activities appear under Synced after upload.

On a linked task, **Update to Zoho** shows title, description, and priority differences before sending them. Zoho status has its own selector. Review corrections to exported time in Integrations so the corrected recording cannot produce a duplicate log. **Zoho tasks** browses a selected project by task list and status. Change a task's Zoho status from its row.

Click a linked task's recorded time to review a work date. Edit **Minutes to upload**, choose billing, and click **Upload to Zoho**. Open Work groups confirmed, unallocated sessions on their recorded date. The history shows the duration sent to Zoho, and the original recordings keep their actual times.

For a meeting or other general activity, right-click the Open Work task and choose **Log time to Zoho…**. Choose a Zoho project and review the entry name, date, duration and billing. The upload adds a standalone entry to the project's timesheet.

Previous integrations are disconnected. Their saved links and submission receipts remain available as history. Schema 12 backs up populated workspaces before the upgrade.
