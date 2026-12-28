# The prototype on AWS

One small server, separate from CORE and ATLAS. After a push to `claude/eboss-prototype` it tests and
installs the new version by itself, usually within two minutes. A version that fails its tests is not
installed; one that does not start is rolled back.

This template is adapted from the one ATLAS uses. **It has not been run on AWS yet**, so watch the first set-up.

## Set it up (about 15 minutes)

1. At <https://www.duckdns.org>, add a name, for example `my-eboss`, and copy your token.
2. In AWS (region Singapore, `ap-southeast-1`), open CloudFormation → Create stack → Upload a template
   file, and choose [`eboss-ec2.yaml`](eboss-ec2.yaml).
3. Fill in the DuckDNS name and token, and an **access code** of 10 or more characters. Keep the rest.
4. Tick the box about IAM resources and create the stack. It costs about US$10 a month (t3.micro).
5. Five to ten minutes after it finishes, open the `WebsiteUrl` in the Outputs tab and type the access code.

Share the link and the access code only with people who should see the prototype: the demo passwords are public.

## If something is wrong

In the Outputs tab, `ConsoleAccess` opens a console in the browser.

| To see | Run |
|---|---|
| The first set-up | `sudo tail -n 80 /var/log/ltdc-eboss-setup.log` |
| Updates | `sudo journalctl -u ltdc-eboss-update -n 60` |
| The program | `sudo journalctl -u ltdc-eboss -n 60` |
| Install now | `sudo ltdc-eboss-update --force` |

## Remove it

Delete the stack in CloudFormation. The server, its disk and the fixed address go with it; delete any
remaining snapshots under EC2 → Snapshots.
