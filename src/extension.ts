/* eslint-disable eqeqeq */
/*---------------------------------------------------------
 * Mailgun Upload Template VSCode
 *
 * extension.ts
 * Created  13/05/2020.
 * Updated  14/06/2020.
 * Author   Allan Nava.
 * Created by Allan Nava.
 * Copyright (C) Allan Nava. All rights reserved.
 *--------------------------------------------------------*/
// The module 'vscode' contains the VS Code extensibility API
// Import the module and reference it with the alias vscode in your code below
import {
	commands,
	ExtensionContext,
	InputBoxOptions,
	OpenDialogOptions,
	Uri,
	window,
	workspace,
	ConfigurationTarget,
	version
} from 'vscode';
import * as os from 'os';
import * as nodePath from 'path';
import * as _ from "lodash";
import * as mkdirp from "mkdirp";
import { existsSync, lstatSync, writeFileSync } from "fs";
import { join } from '@fireflysemantics/join';
import { getConfigTemplate } from './templates';
import { MailgunUtil } from './common/mailgun-util';
///
const CONFIG_NAME 	= "mailgun-config.json";
let homeDir 		= os.homedir();
let CONFIG_PATH : string;
///
///
// this method is called when your extension is activated
// your extension is activated the very first time the command is executed
export function activate(context: ExtensionContext) {
	// Use the console to output diagnostic information (console.log) and errors (console.error)
	// This line of code will only be executed once when your extension is activated
	console.log('Congratulations, your extension "mailgun-upload-template-vscode" is now active!');
	///
	CONFIG_PATH = getConfigPath(CONFIG_NAME);
	/// https://github.com/Microsoft/vscode-extension-samples/blob/master/configuration-sample/src/extension.ts
	//console.log(ConfigurationTarget.Workspace);
	console.log(`CONFIG_PATH = ${CONFIG_PATH}`);
	///
	let configMailgun = commands.registerCommand('mailgun-upload-template-vscode.config', async () => {
		// The code you place here will be executed every time your command is executed
		// Display a message box to the user
		//vscode.window.showInformationMessage('Hello World from Mailgun Upload Template!');
		console.log('configMailgun Congratulations, your extension "mailgun-upload-template-vscode.config" is now active!');
		//
		const apiKey = await promptForApiKey();
		if (_.isNil(apiKey) || apiKey.trim() === "") {
			window.showErrorMessage("The api key must not be empty");
			return;
		}
		const domain = await promptForMGDomain();
		if (_.isNil(domain) || domain.trim() === "") {
			window.showErrorMessage("The mailgun domain must not be empty");
			return;
		}
		console.log(`domain ${domain}`);
		// Display a status bar message to show progress
        window.setStatusBarMessage('Creating the config file ....');
		await createConfigMailgun( apiKey, domain );
	});
	//console.log("configMailgun ", configMailgun);
	/// Added the command for creation configMailgun
	context.subscriptions.push(configMailgun);
	///
	let uploadTemplateMailgun = commands.registerCommand('mailgun-upload-template-vscode.upload',  async (uri: Uri) => {
		// The code you place here will be executed every time your command is executed
		// Display a message box to the user
		//vscode.window.showInformationMessage('Hello World from Mailgun Upload Template!');
		console.log('configMailgun Congratulations, your extension "mailgun-upload-template-vscode.upload" is now active!');
		console.log("uri:", uri);
		///
		let targetFile;
		let templateName;
		if (_.isNil(_.get(uri, "fsPath")) || !lstatSync(uri.fsPath).isFile()) {
			targetFile = await promptForTargetFiles();
		} else {
			targetFile = uri.fsPath;
		}
		/// Bail out if no valid file was provided/selected (e.g. dialog cancelled)
		if (_.isNil(targetFile)) {
			window.showErrorMessage("Please select a valid file");
			return;
		}
		///
		if (!checkConfigFile()) {
			window.showErrorMessage("Please provide your config file!");
			return;
		}
		targetFile  	= targetFile as string;
		templateName 	= nodePath.basename(targetFile);
		templateName 	= templateName.split(".", 1);
		templateName	= templateName[0] as string;
		console.log(`targetFile ${targetFile} | templateName ${templateName}`);
		let content 	= await getText(targetFile);
		if (!content) {
			window.showErrorMessage("The selected file is empty");
			return;
		}
		///
		let config 		= await getConfigFile();
		let configJson;
		try {
			configJson 	= JSON.parse(config);
		} catch (e) {
			window.showErrorMessage("The mailgun config file is not valid JSON");
			return;
		}
		const domain = configJson.DOMAIN || configJson.MAILGUN_DOMAIN;
		const apiKey = configJson.API_KEY;
		if (!domain || !apiKey) {
			window.showErrorMessage("The mailgun config file must define API_KEY and DOMAIN");
			return;
		}
		const mailgun = new MailgunUtil(domain, apiKey);
		const response = await mailgun.uploadTemplate(content, templateName);
		console.log(`Mailgun upload status=${response.status}`);
		if (response.status >= 200 && response.status < 300) {
			window.showInformationMessage(`Mailgun Upload done! ${JSON.stringify(response.data)}`);
		} else {
			const detail = response.data !== undefined ? JSON.stringify(response.data) : response.message;
			window.showErrorMessage(`Mailgun Upload error (${response.status}): ${detail}`);
		}
	});
	/// Added the upload template command
	context.subscriptions.push(uploadTemplateMailgun);
	///
	let getConfigMailgun = commands.registerCommand('mailgun-upload-template-vscode.get-config', () => {
		window.showInformationMessage(`The config path is: ${CONFIG_PATH}`);
	});
	/// Added the upload template command
	context.subscriptions.push(getConfigMailgun);
}
///
// this method is called when your extension is deactivated
export function deactivate() {}
///
async function promptForTargetFiles(): Promise<string | undefined> {
	console.log("promptForTargetFiles()");
	const options: OpenDialogOptions = {
	  canSelectMany: false,
	  openLabel: "Select a file to upload",
	  canSelectFolders: false,
	  canSelectFiles: true,
	};
  
	return window.showOpenDialog(options).then(uri => {
	  if (_.isNil(uri) || _.isEmpty(uri)) {
		return undefined;
	  }
	  return uri[0].fsPath;
	});
}
///
///
async function createConfigMailgun( apiKey : string, domain : string  ) {
	console.log(`createConfigMailgun ${CONFIG_PATH}`);
	// check if exists
	if (existsSync(CONFIG_PATH)) {
	  window.showErrorMessage(`${CONFIG_PATH} already exists`);
	  return;
	}
	domain = domain.trim();
	apiKey = apiKey.trim();
	//
	writeFileSync(CONFIG_PATH, getConfigTemplate( apiKey, domain ), "utf8");
	window.setStatusBarMessage(`Mailgun config created: ${CONFIG_PATH}`);
}
//
async function createDirectory(targetDirectory: string): Promise<void> {
	await mkdirp(targetDirectory, { mode: '0777' });
}
///
function checkConfigFile(){
	if (existsSync(CONFIG_PATH)) {
		return true;
	}
	return false;
}
///
async function getConfigFile(){
	return workspace.openTextDocument(CONFIG_PATH).then((document) => {
		let text = document.getText();
		console.log("getConfigFile",text);
		return text;
	});
}
///
async function getText( uri : string ){
	return workspace.openTextDocument(uri).then((document) => {
		let text = document.getText();
		console.log("getText",text);
		return text;
	});
}
///
function getConfigPath(filename: any){
	// eslint-disable-next-line eqeqeq
	var folder = process.env.APPDATA || (process.platform == 'darwin' ? process.env.HOME + '/Library/Application Support' : process.platform == 'linux' ? join(homeDir, '.config') : '/var/local');
	if(/^[A-Z]\:[/\\]/.test(folder)) {folder = folder.substring(0, 1).toLowerCase() + folder.substring(1);}
	var isInsiders  = version.indexOf("insider") > -1;
	var path = isInsiders ? "/Code - Insiders/User/" : "/Code/User/";
	return join(folder, path, filename ? filename : "");
}
///
function promptForApiKey(): Thenable<string | undefined> {
	const apiKeyPromptOptions: InputBoxOptions = {
	  prompt: "API KEY Mailgun",
	  placeHolder: "API KEY"
	};
	return window.showInputBox(apiKeyPromptOptions);
}
///
function promptForMGDomain(): Thenable<string | undefined> {
	const apiKeyPromptOptions: InputBoxOptions = {
	  prompt: "Mailgun Domain",
	  placeHolder: "MG Domain"
	};
	return window.showInputBox(apiKeyPromptOptions);
}
///